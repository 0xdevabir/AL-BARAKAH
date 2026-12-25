import { createRequire } from 'node:module';
import path from 'node:path';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { type EPrescription, ePrescriptionSchema } from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { badRequest, conflict, ENV, type Env, PRISMA } from '@albarakah/nest-common';
import { createWorker, type Worker } from 'tesseract.js';
import { z } from 'zod';
import { StorageService } from '../storage/storage.module.js';
import { type CatalogueRow, matchMedicine, parseRxText } from './rx-parse.js';

const MAX_PAGE_BYTES = 8 * 1024 * 1024;
/** The local reader holds a few hundred MB while loaded; it is dropped when nobody has used it for this long. */
const IDLE_MS = 3 * 60_000;

export type RxReading = { engine: 'claude' | 'local'; text: string; prescription: EPrescription };
type Page = { bytes: Buffer; type: 'image/jpeg' | 'image/png' | 'image/webp' };

const str = { type: 'string' } as const;
const READING_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['text', 'diagnosis', 'items', 'advice', 'followUpDays'],
  properties: {
    text: { ...str, description: 'Everything written on the pages, line by line, as written. Put [?] where a word cannot be read.' },
    diagnosis: str,
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['medicine', 'dose', 'frequency', 'days', 'instructions'],
        properties: {
          medicine: { ...str, description: 'The medicine name as written, with its form, without the strength.' },
          dose: { ...str, description: 'Strength, e.g. 500 mg. Empty if not written.' },
          frequency: { ...str, description: 'Morning+noon+night such as 1+0+1, or "As needed". Empty if not written.' },
          days: { type: 'integer', description: 'How many days. 0 if not written.' },
          instructions: { ...str, description: 'e.g. After food. Empty if not written.' },
        },
      },
    },
    advice: str,
    followUpDays: { type: 'integer', description: 'Days until the follow-up. 0 if not written.' },
  },
} as const;
const readingSchema = z.object({
  text: z.string(), diagnosis: z.string(), advice: z.string(), followUpDays: z.number(),
  items: z.array(z.object({ medicine: z.string(), dose: z.string(), frequency: z.string(), days: z.number(), instructions: z.string() })),
});

const PROMPT = `These are photos of one prescription a doctor in Bangladesh wrote by hand during an online visit. Copy it into the fields so the doctor can check it before it goes to the patient.

Copy only what is on the paper. A wrong medicine or strength can hurt the patient, and the doctor is relying on you to show what you could not read: where a name, strength or number is unclear, write [?] in its place instead of choosing the likeliest reading. Leave a field empty, or 0, when the paper does not say.`;

/**
 * Reads a photographed prescription into a draft. The doctor always confirms or corrects it; nothing here is saved.
 * With ANTHROPIC_API_KEY, Claude reads the photos. Without it a reader on this server does, which copes with print and
 * neat capitals but not most handwriting.
 */
@Injectable()
export class RxReader implements OnModuleDestroy {
  private readonly log = new Logger('RxReader');
  private readonly claude?: Anthropic;
  private local?: Promise<Worker>;
  private idle?: NodeJS.Timeout;
  /** One page at a time on this server, so several doctors at once cannot exhaust its memory. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient, @Inject(ENV) env: Env, private readonly storage: StorageService) {
    if (env.ANTHROPIC_API_KEY) this.claude = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 90_000, maxRetries: 1 });
  }

  async read(keys: string[]): Promise<RxReading> {
    const pages = await Promise.all(keys.map(async (k): Promise<Page> => {
      const { bytes } = await this.storage.read(k, MAX_PAGE_BYTES).catch((err) => {
        if (err?.code === 'FILE_TOO_LARGE') throw err;
        throw badRequest('INVALID_FILE', 'Upload the photo again');
      });
      const type = sniff(bytes);
      if (!type) throw badRequest('INVALID_FILE', 'Take a photo of the paper. Other files cannot be read.');
      return { bytes, type };
    }));
    // Names only, for matching what was written to a product the patient can order.
    const catalogue = await this.prisma.medicine.findMany({ where: { isActive: true }, select: { id: true, name: true, genericName: true, strength: true, isRx: true } });
    if (this.claude) {
      try {
        return await this.withClaude(this.claude, pages, catalogue);
      } catch (err) {
        // The visit is live: fall back to the reader here rather than leave the doctor waiting.
        this.log.warn(`Claude could not read a prescription: ${err instanceof Anthropic.APIError ? `${err.status} ${err.type ?? ''}` : (err as Error).message}`);
      }
    }
    return this.locally(pages, catalogue);
  }

  private async withClaude(claude: Anthropic, pages: Page[], catalogue: CatalogueRow[]): Promise<RxReading> {
    const res = await claude.beta.messages.create({
      model: 'claude-opus-5-6',
      max_tokens: 16_000,
      // If the model declines, the API retries on another one itself.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: READING_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          ...pages.map((p) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: p.type, data: p.bytes.toString('base64') } })),
          { type: 'text' as const, text: PROMPT },
        ],
      }],
    });
    if (res.stop_reason !== 'end_turn') throw new Error(`stopped: ${res.stop_reason}`);
    const json = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const r = readingSchema.parse(JSON.parse(json));
    const cap = (s: string, n: number) => s.trim().slice(0, n);
    const int = (n: number) => Math.min(365, Math.max(0, Math.round(n)));
    const items = r.items.filter((i) => i.medicine.trim()).slice(0, 20).map((i) => {
      const hit = i.medicine.includes('[?]') || i.dose.includes('[?]') ? null : matchMedicine(i.medicine, i.dose, catalogue);
      return {
        medicine: cap(hit?.exactStrength ? hit.row.name : i.medicine, 160),
        ...(hit?.exactStrength && !hit.row.isRx ? { medicineId: hit.row.id } : {}),
        dose: cap(i.dose, 60), frequency: cap(i.frequency, 40), days: int(i.days), instructions: cap(i.instructions, 200),
      };
    });
    const prescription = ePrescriptionSchema.parse({ diagnosis: cap(r.diagnosis, 300), items, advice: cap(r.advice, 1000), followUpDays: int(r.followUpDays) });
    return { engine: 'claude', text: r.text.slice(0, 8000), prescription };
  }

  private async locally(pages: Page[], catalogue: CatalogueRow[]): Promise<RxReading> {
    const job = this.queue.then(async () => {
      clearTimeout(this.idle);
      try {
        const worker = await (this.local ??= startWorker());
        const texts: string[] = [];
        for (const p of pages) texts.push((await worker.recognize(p.bytes)).data.text);
        return texts.join('\n');
      } catch (err) {
        this.log.error(`Local reader failed: ${err}`);
        await this.stop();
        throw conflict('READER_FAILED', 'The photo could not be read. Type the medicines instead; the photo is still kept.');
      } finally {
        this.idle = setTimeout(() => void this.stop(), IDLE_MS);
        this.idle.unref();
      }
    });
    this.queue = job.catch(() => undefined);
    const text = (await job).trim();
    return { engine: 'local', text: text.slice(0, 8000), prescription: parseRxText(text, catalogue) };
  }

  private async stop() {
    const w = this.local;
    this.local = undefined;
    await w?.then((x) => x.terminate()).catch(() => undefined);
  }

  async onModuleDestroy() {
    clearTimeout(this.idle);
    await this.stop();
  }
}

/** The language data ships with the app, so nothing is downloaded while a patient waits. */
function startWorker() {
  const data = path.join(path.dirname(createRequire(import.meta.url).resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
  // Without an errorHandler tesseract.js throws outside the promise, which would take the whole service down.
  return createWorker('eng', 1, { langPath: data, gzip: true, cacheMethod: 'none', errorHandler: () => undefined });
}

/** By content, not by the name or type the browser claimed. */
function sniff(b: Buffer): Page['type'] | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.subarray(0, 4).toString('latin1') === '\x89PNG') return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}
