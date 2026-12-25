import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import 'reflect-metadata';
import { createPrisma, type PrismaClient } from '@albarakah/database';
import { createNestApp, loadEnv, TokenService } from '@albarakah/nest-common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PartnerBilling } from '../src/consultations/partner-billing.js';

/** A student at a medical centre: arriving, being picked up, the call, the chat on their phone, and the centre's bill. */
let app: NestFastifyApplication;
let prisma: PrismaClient;
let tokens: TokenService;
const uniq = () => randomUUID().replaceAll('-', '').slice(0, 10);
let seq = 0;
const phone = () => `+88018${String(Date.now() % 100_000).padStart(5, '0')}${String(seq++ % 1000).padStart(3, '0')}`;
interface Actor { id: string; auth: string }

async function sign(id: string, role: 'PARTNER' | 'DOCTOR' | 'ADMIN' | 'CUSTOMER'): Promise<Actor> {
  return { id, auth: `Bearer ${await tokens.sign({ id, role, mfa: role === 'ADMIN' })}` };
}
async function call(method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, who?: Actor, body?: object) {
  const res = await app.inject({ method, url, headers: who ? { authorization: who.auth } : {}, ...(body ? { payload: body } : {}) });
  let json: any = null;
  try { json = res.json(); } catch { /* not JSON */ }
  return { status: res.statusCode, json };
}
async function centre() {
  const org = await prisma.organization.create({ data: { name: `Uni ${uniq()}`, code: uniq().toUpperCase(), slug: uniq(), contactName: 'Desk', contactEmail: `${uniq()}@example.com`, contactPhone: phone(), ratePoisha: 40_000 } });
  const owner = await prisma.user.create({ data: { phone: phone(), name: 'Owner', role: 'PARTNER', partnerRole: 'OWNER', kioskOrgId: org.id } });
  const desk = await prisma.user.create({ data: { phone: phone(), name: 'Desk', role: 'PARTNER', partnerRole: 'DESK', kioskOrgId: org.id } });
  return { org, owner: await sign(owner.id, 'PARTNER'), desk: await sign(desk.id, 'PARTNER') };
}
async function doctor() {
  const u = await prisma.user.create({ data: { phone: phone(), name: `Dr ${uniq()}`, role: 'DOCTOR' } });
  const d = await prisma.doctor.create({ data: { userId: u.id, bmdcNo: `A-${uniq()}`, specialty: 'Medicine', channels: ['IN_APP'], onboardedAt: new Date(), tier: 'INTERN' } });
  return { d, who: await sign(u.id, 'DOCTOR') };
}
const triage = { forWhom: 'SELF', age: 21, sex: 'MALE', area: 'general', symptoms: ['Fever'], duration: 'DAYS', severity: 'MILD', redFlags: [] };
const arrive = (who: Actor, body: object) => call('POST', '/partner/sessions', who, { triage, reason: 'Fever since yesterday', ...body });

/** Doctors live on this shared test Redis are only ever this file's own. */
async function goLive(who: Actor) {
  expect((await call('PUT', '/doctor/duty', who, { onDuty: true })).status).toBe(200);
}
const off = (who: Actor) => call('PUT', '/doctor/duty', who, { onDuty: false });

beforeAll(async () => {
  process.loadEnvFile(resolve(import.meta.dirname, '../../../.env'));
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/albarakah_test';
  Object.assign(process.env, { DATABASE_URL: url.toString(), NODE_ENV: 'test', SERVICE_ROLE: 'api', BKASH_MODE: 'fake', DEMO_LOGIN: 'false' });
  app = await createNestApp(loadEnv(), AppModule.forRole('api'), { rateLimit: false });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  tokens = app.get(TokenService, { strict: false });
  prisma = createPrisma(url.toString(), 5);
});
afterAll(async () => {
  await app?.close();
  await prisma?.$disconnect();
});

describe('a visit at a medical centre', () => {
  it('tracks the student from the first visit, without mixing people up', async () => {
    const { org, owner, desk } = await centre();
    const { who: doc } = await doctor();
    await goLive(doc);
    const p = '01712345678';
    const a = await arrive(desk, { patientName: 'Rahim Uddin', patientPhone: p });
    expect(a.status, JSON.stringify(a.json)).toBe(201);
    await arrive(desk, { patientName: 'rahim uddin', patientPhone: p });
    await arrive(desk, { patientName: 'Karim', patientPhone: p });
    expect(await prisma.centrePatient.count({ where: { organizationId: org.id } })).toBe(2);
    const list = await call('GET', '/partner/patients?q=rahim', owner);
    expect(list.json).toHaveLength(1);
    // Another centre cannot open the record.
    const other = await centre();
    expect((await call('GET', `/partner/patients/${list.json[0].id}`, other.owner)).status).toBe(404);
    await off(doc);
  });

  it('refuses a photo uploaded by someone else', async () => {
    const { desk } = await centre();
    const r = await arrive(desk, { patientName: 'Rahim', photoKey: 'faces/someone-else/x.jpg' });
    expect(r.status).toBe(400);
  });

  it('runs the whole visit: pick up, call, chat from the phone, and one bill', async () => {
    const { org, owner, desk } = await centre();
    const pair = [(await doctor()).who, (await doctor()).who];
    await goLive(pair[0]!);
    const a = await arrive(desk, { patientName: 'Salma', patientPhone: '01812345678' });
    const id = a.json.id as string;
    // Nobody can call before a doctor has the patient.
    expect((await call('POST', `/calls/${id}/start`, desk, { peer: 'kiosk-tablet-1' })).status).toBeGreaterThanOrEqual(400);
    const claims = await Promise.all(pair.map((w) => call('POST', `/doctor/requests/${id}/claim`, w)));
    expect(claims.map((c) => c.status).filter((s) => s === 201)).toHaveLength(1);
    const doc = pair[claims.findIndex((c) => c.status === 201)]!;
    await off(pair[0]!);

    const ring = await call('POST', `/calls/${id}/start`, doc, { peer: 'doctor-laptop-1', video: true });
    expect(ring.status, JSON.stringify(ring.json)).toBe(201);
    // Whoever joins while it rings is told whether to answer with a camera.
    expect((await call('POST', `/calls/${id}/ticket`, desk)).json.state).toMatchObject({ callId: ring.json.callId, video: true });
    const card = await call('GET', `/chat/${id}/phone`, desk);
    expect(card.json.qrSvg).toContain('<svg');
    const token = decodeURIComponent(card.json.url.split('#')[1]).slice(id.length + 1);

    // The first device to answer takes the call; the second is told so.
    const [x, y] = await Promise.all([
      call('POST', `/calls/${id}/accept`, desk, { callId: ring.json.callId, peer: 'kiosk-tablet-1' }),
      call('POST', `/guest/calls/${id}/accept?t=${token}`, undefined, { callId: ring.json.callId, peer: 'patient-phone-1' }),
    ]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    expect((await call('POST', `/calls/${id}/hangup`, doc, { callId: ring.json.callId, peer: 'doctor-laptop-1' })).status).toBe(201);

    // The code opens this visit only, and only with its own token.
    expect((await call('GET', `/guest/chat/${id}?t=wrong`)).status).toBe(404);
    expect((await call('GET', `/guest/chat/${id}`)).status).toBe(404);
    expect((await call('POST', `/guest/chat/${id}/messages?t=${token}`, undefined, { body: 'Here is the rash' })).status).toBe(201);
    const thread = await call('GET', `/chat/${id}`, doc);
    expect(thread.json.messages[0]).toMatchObject({ body: 'Here is the rash', viaPhone: true, from: 'patient', mine: false });
    expect(thread.json.peer.name).toBe('Salma');
    const stranger = await doctor();
    expect((await call('GET', `/chat/${id}`, stranger.who)).status).toBe(404);
    expect((await call('POST', `/calls/${id}/start`, stranger.who, { peer: 'stranger-laptop' })).status).toBe(404);

    // Month end.
    const month = '2026-03';
    await prisma.consultation.update({ where: { id }, data: { status: 'COMPLETED', prescribedAt: new Date(), createdAt: new Date('2026-03-15T06:00:00Z') } });
    const billing = app.get(PartnerBilling, { strict: false });
    await billing.draft(month);
    await billing.draft(month);
    const fee = (await prisma.consultation.findUniqueOrThrow({ where: { id } })).feePoisha;
    const invoices = await prisma.partnerInvoice.findMany({ where: { organizationId: org.id } });
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ sessions: 1, amountPoisha: fee, status: 'PENDING' });
    expect(fee).toBeGreaterThan(0);
    expect((await call('GET', '/partner/billing', owner)).json.duePoisha).toBe(fee);
    // Desk accounts do not see money, and partners cannot mark their own bill paid.
    expect((await call('GET', '/partner/billing', desk)).status).toBe(403);
    expect((await call('POST', `/admin/partner-invoices/${invoices[0]!.id}/pay`, owner, { method: 'BANK', reference: 'x' })).status).toBe(403);
    const other = await centre();
    expect((await call('GET', `/partner/billing/${invoices[0]!.id}`, other.owner)).status).toBe(404);
  });
});
