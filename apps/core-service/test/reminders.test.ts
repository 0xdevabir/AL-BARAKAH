import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import 'reflect-metadata';
import { createPrisma, type PrismaClient } from '@albarakah/database';
import { createNestApp, loadEnv, TokenService } from '@albarakah/nest-common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { RemindersService } from '../src/consultations/reminders.module.js';

/** The medicine plan a patient follows after a visit, and the reminders sent for it and for follow-ups. */
let app: NestFastifyApplication;
let prisma: PrismaClient;
let tokens: TokenService;
let reminders: RemindersService;
const uniq = () => randomUUID().replaceAll('-', '').slice(0, 10);
const phone = () => `+88018${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
/** An instant given as Bangladesh wall-clock time. */
const dhaka = (s: string) => new Date(`${s}:00+06:00`);
const TIMES = { MORNING: 480, NOON: 840, EVENING: 1080, NIGHT: 1260 };
const RX = {
  diagnosis: 'Viral fever', advice: 'Rest', followUpDays: 5,
  items: [{ medicine: 'Paracetamol', dose: '500 mg', frequency: '1+0+1', days: 3, instructions: 'After food' }, { medicine: 'Antacid', dose: '', frequency: 'As needed', days: 0, instructions: '' }],
};

async function person(role: 'CUSTOMER' | 'DOCTOR') {
  const u = await prisma.user.create({ data: { phone: phone(), name: role === 'DOCTOR' ? `Dr. ${uniq()}` : `Patient ${uniq()}`, role } });
  return { id: u.id, name: u.name!, auth: `Bearer ${await tokens.sign({ id: u.id, role, mfa: false })}` };
}
async function visit(prescribedAt: Date, rx: object = RX, organizationId?: string) {
  const doc = await person('DOCTOR');
  const patient = await person('CUSTOMER');
  const d = await prisma.doctor.create({ data: { userId: doc.id, bmdcNo: `A-${uniq()}`, specialty: 'Medicine', channels: ['GOOGLE_MEET'], onboardedAt: new Date() } });
  const days = (rx as typeof RX).followUpDays;
  const c = await prisma.consultation.create({
    data: {
      code: `DC${uniq()}`, doctorId: d.id, customerId: patient.id, startsAt: prescribedAt, endsAt: new Date(prescribedAt.getTime() + 20 * 60_000), status: 'COMPLETED', acceptedAt: prescribedAt,
      channel: 'GOOGLE_MEET', feePoisha: 50_000, patientPhone: '+8801711111111', prescription: rx, prescribedAt, createdAt: prescribedAt, organizationId,
      followUpAt: days ? new Date(prescribedAt.getTime() + days * 86_400_000) : null,
    },
  });
  return { doc, d, patient, c };
}
async function call(method: 'GET' | 'POST' | 'PUT', url: string, who: { auth: string }, body?: object) {
  const r = await app.inject({ method, url, headers: { authorization: who.auth }, ...(body ? { payload: body } : {}) });
  return { status: r.statusCode, json: r.json() };
}
const inbox = (userId: string, kind: string) => prisma.notification.findMany({ where: { userId, kind } });

beforeAll(async () => {
  process.loadEnvFile(resolve(import.meta.dirname, '../../../.env'));
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/albarakah_test';
  Object.assign(process.env, { DATABASE_URL: url.toString(), NODE_ENV: 'test', SERVICE_ROLE: 'api', BKASH_MODE: 'fake', DEMO_LOGIN: 'false' });
  app = await createNestApp(loadEnv(), AppModule.forRole('api'), { rateLimit: false });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  tokens = app.get(TokenService, { strict: false });
  reminders = app.get(RemindersService, { strict: false });
  prisma = createPrisma(url.toString(), 5);
});
afterAll(async () => {
  await app?.close();
  await prisma?.$disconnect();
});
beforeEach(async () => { await prisma.medicinePlan.deleteMany(); });

describe('medicine plan', () => {
  it('starts with usual times and no reminders, and ticks doses on and off', async () => {
    const { patient, c } = await visit(dhaka('2026-12-01T15:00'));
    const first = await call('GET', `/consultations/${c.id}/plan`, patient);
    expect(first.json).toMatchObject({ remind: false, taken: [], times: TIMES, endsAt: dhaka('2026-12-04T15:00').toISOString() });
    await Promise.all(['2026-12-01.NIGHT', '2026-12-02.MORNING'].map((key) => call('POST', `/consultations/${c.id}/plan/taken`, patient, { key, taken: true })));
    const again = await call('POST', `/consultations/${c.id}/plan/taken`, patient, { key: '2026-12-01.NIGHT', taken: true });
    expect(again.json.taken.sort()).toEqual(['2026-12-01.NIGHT', '2026-12-02.MORNING']);
    const off = await call('POST', `/consultations/${c.id}/plan/taken`, patient, { key: '2026-12-01.NIGHT', taken: false });
    expect(off.json.taken).toEqual(['2026-12-02.MORNING']);
  });

  it('refuses doses and times that make no sense, and other people', async () => {
    const { patient, c } = await visit(dhaka('2026-12-01T15:00'));
    for (const key of ['2026-12-01.MORNING', '2026-12-02.NOON', '2026-12-09.NIGHT', '2026-99-99.NIGHT', 'nonsense']) {
      expect((await call('POST', `/consultations/${c.id}/plan/taken`, patient, { key, taken: true })).status, key).toBe(400);
    }
    expect((await call('PUT', `/consultations/${c.id}/plan`, patient, { remind: true, times: { ...TIMES, NOON: 400 } })).status).toBe(400);
    const stranger = await person('CUSTOMER');
    expect((await call('GET', `/consultations/${c.id}/plan`, stranger)).status).toBe(404);
    expect((await call('PUT', `/consultations/${c.id}/plan`, stranger, { remind: true, times: TIMES })).status).toBe(404);
    const loose = await visit(dhaka('2026-12-01T15:00'), { ...RX, items: [RX.items[1]] });
    expect((await call('PUT', `/consultations/${loose.c.id}/plan`, loose.patient, { remind: true, times: TIMES })).status).toBe(400);
  });

  it('reminds once at each chosen time, never late, never for a dose already taken, and stops with the course', async () => {
    const { patient, c } = await visit(dhaka('2026-12-01T15:00'));
    await reminders.save(patient.id, c.id, { remind: true, times: { ...TIMES, MORNING: 450 } }, dhaka('2026-12-01T15:05'));
    const sent = async () => (await inbox(patient.id, 'medicine.due')).length;
    await reminders.tick(dhaka('2026-12-01T20:59'));
    expect(await sent()).toBe(0);
    await Promise.all([reminders.tick(dhaka('2026-12-01T21:00')), reminders.tick(dhaka('2026-12-01T21:00'))]);
    await reminders.tick(dhaka('2026-12-01T21:01'));
    expect(await sent()).toBe(1);
    // The worker was down for half an hour: that dose is not called out late.
    await reminders.tick(dhaka('2026-12-02T08:00'));
    expect(await sent()).toBe(1);
    await reminders.mark(patient.id, c.id, { key: '2026-12-02.NIGHT', taken: true });
    await reminders.tick(dhaka('2026-12-02T21:00'));
    expect(await sent()).toBe(1);
    await reminders.tick(dhaka('2026-12-03T07:30'));
    expect(await sent()).toBe(2);
    await reminders.tick(dhaka('2026-12-04T21:00'));
    expect(await sent()).toBe(2);
    const [note] = await inbox(patient.id, 'medicine.due');
    expect(note!.link).toBe(`/doctors/bookings/${c.id}?plan=1`);
    expect(`${note!.title} ${note!.body}`, 'no medicine names on a locked screen').not.toMatch(/paracetamol/i);
  });

  it('sends nothing until it is asked to, or after it is switched off', async () => {
    const { patient, c } = await visit(dhaka('2026-12-01T15:00'));
    await reminders.mark(patient.id, c.id, { key: '2026-12-01.NIGHT', taken: true });
    await reminders.tick(dhaka('2026-12-02T08:00'));
    await reminders.save(patient.id, c.id, { remind: true, times: TIMES }, dhaka('2026-12-02T09:00'));
    await reminders.save(patient.id, c.id, { remind: false, times: TIMES }, dhaka('2026-12-02T09:01'));
    await reminders.tick(dhaka('2026-12-02T21:00'));
    expect(await inbox(patient.id, 'medicine.due')).toHaveLength(0);
  });
});

describe('follow-up reminder', () => {
  it('comes once, the day before, in the daytime', async () => {
    const { patient, d, c } = await visit(dhaka('2026-12-01T15:00'));
    for (const t of ['2026-12-04T20:00', '2026-12-05T07:00']) await reminders.tick(dhaka(t));
    expect(await inbox(patient.id, 'followup.due')).toHaveLength(0);
    await reminders.tick(dhaka('2026-12-05T09:00'));
    await reminders.tick(dhaka('2026-12-05T09:01'));
    const notes = await inbox(patient.id, 'followup.due');
    expect(notes.map((n) => [n.title, n.link])).toEqual([['Your follow-up is due tomorrow', `/doctors/${d.id}`]]);
    expect((await prisma.consultation.findUniqueOrThrow({ where: { id: c.id } })).followUpRemindedAt).toBeTruthy();
  });

  it('stays silent when the patient has already booked, or the visit was at a medical centre', async () => {
    const { patient, d } = await visit(dhaka('2026-12-01T15:00'));
    await prisma.consultation.create({
      data: { code: `DC${uniq()}`, doctorId: d.id, customerId: patient.id, startsAt: dhaka('2026-12-06T10:00'), endsAt: dhaka('2026-12-06T10:20'), status: 'CONFIRMED', channel: 'GOOGLE_MEET', feePoisha: 0, patientPhone: '+8801711111111', createdAt: dhaka('2026-12-02T10:00') },
    });
    const org = await prisma.organization.create({ data: { name: `Centre ${uniq()}`, code: uniq(), slug: uniq() } });
    const kiosk = await visit(dhaka('2026-12-01T15:00'), RX, org.id);
    await reminders.tick(dhaka('2026-12-05T10:00'));
    expect(await inbox(patient.id, 'followup.due')).toHaveLength(0);
    expect(await inbox(kiosk.patient.id, 'followup.due')).toHaveLength(0);
    expect((await call('GET', `/consultations/${kiosk.c.id}/plan`, kiosk.patient)).status).toBe(404);
  });
});
