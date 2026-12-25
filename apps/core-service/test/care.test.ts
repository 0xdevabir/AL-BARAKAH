import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import 'reflect-metadata';
import { createPrisma, type PrismaClient } from '@albarakah/database';
import { createNestApp, loadEnv, TokenService } from '@albarakah/nest-common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { MeetingsService } from '../src/meetings/meetings.service.js';
import { OrdersController } from '../src/orders/orders.module.js';

/** Scheduled video calls, chat, the note taker's draft and the QR share link. */
let app: NestFastifyApplication;
let prisma: PrismaClient;
let tokens: TokenService;

const uniq = () => randomUUID().replaceAll('-', '').slice(0, 10);
let seq = 0;
const phone = () => `+88019${String(Date.now() % 100_000).padStart(5, '0')}${String(seq++ % 1000).padStart(3, '0')}`;
interface Actor { id: string; auth: string }

async function actor(role: 'CUSTOMER' | 'DOCTOR' | 'ADMIN', email?: string): Promise<Actor> {
  const u = await prisma.user.create({ data: { phone: phone(), name: `${role} ${uniq()}`, role, email } });
  return { id: u.id, auth: `Bearer ${await tokens.sign({ id: u.id, role, mfa: role === 'ADMIN' })}` };
}
async function call(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, who?: Actor, body?: object) {
  const res = await app.inject({ method, url, headers: who ? { authorization: who.auth } : {}, ...(body ? { payload: body } : {}) });
  let json: any = null;
  try { json = res.json(); } catch { /* not JSON */ }
  return { status: res.statusCode, json };
}

/** A doctor, a patient and a paid, accepted visit starting in `inMin` minutes. */
async function visit(inMin = 30) {
  const doc = await actor('DOCTOR');
  const d = await prisma.doctor.create({
    data: { userId: doc.id, bmdcNo: `A-${uniq()}`, specialty: 'Medicine', channels: ['GOOGLE_MEET'], meetLink: 'https://meet.google.com/abc-defg-hij', onboardedAt: new Date() },
  });
  const patient = await actor('CUSTOMER', `p-${uniq()}@example.com`);
  const startsAt = new Date(Date.now() + inMin * 60_000);
  const c = await prisma.consultation.create({
    data: {
      code: `DC${uniq()}`, doctorId: d.id, customerId: patient.id, startsAt, endsAt: new Date(startsAt.getTime() + 20 * 60_000),
      status: 'CONFIRMED', acceptedAt: new Date(), channel: 'GOOGLE_MEET', feePoisha: 50_000, patientPhone: '+8801711111111',
      notes: 'private: suspect anxiety',
    },
  });
  return { doc, d, patient, c };
}

beforeAll(async () => {
  process.loadEnvFile(resolve(import.meta.dirname, '../../../.env'));
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/albarakah_test';
  Object.assign(process.env, { DATABASE_URL: url.toString(), NODE_ENV: 'test', SERVICE_ROLE: 'api', BKASH_MODE: 'fake', DEMO_LOGIN: 'false' });
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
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

describe('scheduled video calls', () => {
  it('books a call, tells both sides, and shows it to the patient', async () => {
    const { doc, patient, c } = await visit();
    const r = await call('POST', `/doctor/bookings/${c.id}/meetings`, doc, { startsAt: new Date(Date.now() + 60 * 60_000).toISOString(), durationMinutes: 20, agenda: 'Bring reports' });
    expect(r.status).toBe(201);
    expect(r.json.provider).toBe('LINK');
    // Calls run on our own audio call unless the doctor picks an outside service.
    expect(r.json).toMatchObject({ own: true, joinUrl: '' });
    const notes = await prisma.notification.findMany({ where: { userId: { in: [doc.id, patient.id] }, kind: 'meeting.scheduled' } });
    expect(notes.map((n) => n.userId).sort()).toEqual([doc.id, patient.id].sort());

    const mine = await call('GET', '/me/meetings', patient);
    expect(mine.json.map((m: { id: string }) => m.id)).toContain(r.json.id);
    expect(mine.json[0].role).toBe('patient');

    const booking = await call('GET', `/consultations/${c.id}`, patient);
    expect(booking.json.meetings).toHaveLength(1);
    // The doctor's private notes never reach the patient.
    expect(booking.json.notes).toBeNull();
    expect(booking.json.rxDraft).toBeUndefined();
  });

  it('refuses a second call at the same time and someone else\'s booking', async () => {
    const { doc, c } = await visit();
    const at = new Date(Date.now() + 3 * 3_600_000).toISOString();
    expect((await call('POST', `/doctor/bookings/${c.id}/meetings`, doc, { startsAt: at })).status).toBe(201);
    const clash = await call('POST', `/doctor/bookings/${c.id}/meetings`, doc, { startsAt: at });
    expect(clash.status).toBe(409);
    expect(clash.json.code).toBe('MEETING_CLASH');
    const other = await visit();
    expect((await call('POST', `/doctor/bookings/${c.id}/meetings`, other.doc, { startsAt: at })).status).toBe(404);
  });

  it('reminds 10 minutes before, then goes live with a join-now alert', async () => {
    const { doc, patient, c } = await visit();
    const r = await call('POST', `/doctor/bookings/${c.id}/meetings`, doc, { startsAt: new Date(Date.now() + 2 * 3_600_000).toISOString() });
    const meetings = app.get(MeetingsService, { strict: false });
    await prisma.meeting.update({ where: { id: r.json.id }, data: { startsAt: new Date(Date.now() + 5 * 60_000), endsAt: new Date(Date.now() + 25 * 60_000) } });
    await meetings.tick();
    expect((await prisma.meeting.findUniqueOrThrow({ where: { id: r.json.id } })).remindedAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { userId: patient.id, kind: 'meeting.reminder' } })).toBe(1);
    // Running twice must not send twice.
    await meetings.tick();
    expect(await prisma.notification.count({ where: { userId: patient.id, kind: 'meeting.reminder' } })).toBe(1);

    await prisma.meeting.update({ where: { id: r.json.id }, data: { startsAt: new Date(Date.now() - 60_000) } });
    await meetings.tick();
    expect((await prisma.meeting.findUniqueOrThrow({ where: { id: r.json.id } })).status).toBe('LIVE');
    expect(await prisma.notification.count({ where: { userId: patient.id, kind: 'meeting.live' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: doc.id, kind: 'meeting.live' } })).toBe(1);
  });

  it('moves and cancels a call, and the patient cancelling the booking cancels its call', async () => {
    const { doc, patient, c } = await visit(24 * 60);
    const r = await call('POST', `/doctor/bookings/${c.id}/meetings`, doc, { startsAt: new Date(Date.now() + 25 * 3_600_000).toISOString() });
    const moved = await call('PATCH', `/doctor/meetings/${r.json.id}`, doc, { startsAt: new Date(Date.now() + 26 * 3_600_000).toISOString() });
    expect(moved.status).toBe(200);
    expect(await prisma.notification.count({ where: { userId: patient.id, kind: 'meeting.changed' } })).toBe(1);
    const cancel = await call('POST', `/consultations/${c.id}/cancel`, patient, {});
    expect(cancel.status).toBe(201);
    expect((await prisma.meeting.findUniqueOrThrow({ where: { id: r.json.id } })).status).toBe('CANCELLED');
  });

  it('says Google is not set up when the keys are missing', async () => {
    const { doc } = await visit();
    expect((await call('GET', '/doctor/google', doc)).json).toMatchObject({ configured: false, connected: false });
    const r = await call('POST', '/doctor/google/connect', doc);
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('GOOGLE_NOT_CONFIGURED');
    expect((await call('POST', `/doctor/bookings/x/meetings`, doc, { startsAt: new Date().toISOString(), provider: 'GOOGLE_MEET' })).status).toBe(404);
  });
});

describe('patient-doctor chat', () => {
  it('delivers messages, marks them read and keeps outsiders out', async () => {
    const { doc, patient, c } = await visit();
    const sent = await call('POST', `/chat/${c.id}/messages`, patient, { body: 'My fever is back' });
    expect(sent.status).toBe(201);
    expect((await call('GET', '/chat/unread', doc)).json.byConsultation[c.id]).toBe(1);
    expect(await prisma.notification.count({ where: { userId: doc.id, kind: 'chat.message' } })).toBe(1);
    // A second message soon after does not add another inbox row.
    await call('POST', `/chat/${c.id}/messages`, patient, { body: 'Since last night' });
    expect(await prisma.notification.count({ where: { userId: doc.id, kind: 'chat.message' } })).toBe(1);

    const thread = await call('GET', `/chat/${c.id}`, doc);
    expect(thread.json.side).toBe('doctor');
    expect(thread.json.messages.map((m: { body: string }) => m.body)).toEqual(['My fever is back', 'Since last night']);
    expect((await call('GET', '/chat/unread', doc)).json.total).toBe(0);
    const back = await call('GET', `/chat/${c.id}`, patient);
    expect(back.json.messages.every((m: { readAt: string | null }) => m.readAt)).toBe(true);

    const stranger = await actor('CUSTOMER');
    expect((await call('GET', `/chat/${c.id}`, stranger)).status).toBe(404);
    expect((await call('POST', `/chat/${c.id}/messages`, stranger, { body: 'hi' })).status).toBe(404);
    expect((await call('POST', `/chat/${c.id}/messages`, patient, { body: '', file: { key: 'consult/other/x.jpg', name: 'x', contentType: 'image/jpeg' } })).status).toBe(400);
  });

  it('closes a week after a completed visit', async () => {
    const { patient, c } = await visit();
    await prisma.consultation.update({ where: { id: c.id }, data: { status: 'COMPLETED', prescribedAt: new Date(Date.now() - 9 * 86_400_000) } });
    const r = await call('POST', `/chat/${c.id}/messages`, patient, { body: 'One more question' });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('CHAT_CLOSED');
  });
});

describe('floating note taker and QR share', () => {
  it('saves the doctor\'s draft and returns it, never to the patient', async () => {
    const { doc, patient, c } = await visit();
    const rx = { diagnosis: 'Viral fever', items: [{ medicine: 'Paracetamol', dose: '500 mg', frequency: '1+1+1', days: 3, instructions: '' }, { medicine: '', dose: '', frequency: '', days: 0, instructions: '' }], advice: '', followUpDays: 7 };
    expect((await call('PUT', `/doctor/bookings/${c.id}/draft`, doc, { notes: 'BP 120/80', rx })).status).toBe(200);
    const d = await call('GET', `/doctor/bookings/${c.id}/draft`, doc);
    expect(d.json.notes).toBe('BP 120/80');
    expect(d.json.rx.items[0].medicine).toBe('Paracetamol');
    const pv = await call('GET', `/consultations/${c.id}`, patient);
    expect(JSON.stringify(pv.json)).not.toContain('BP 120/80');
  });

  it('opens a completed visit by QR without signing in, and only with the right token', async () => {
    const { doc, c } = await visit();
    await prisma.consultation.update({
      where: { id: c.id },
      data: { status: 'COMPLETED', prescribedAt: new Date(), prescription: { diagnosis: 'Gastritis', items: [{ medicine: 'Omeprazole', dose: '20 mg', frequency: '1+0+1', days: 14, instructions: 'Before meal' }], advice: '', followUpDays: 14 } },
    });
    const share = await call('GET', `/doctor/bookings/${c.id}/share`, doc);
    expect(share.status).toBe(200);
    expect(share.json.qrSvg).toContain('<svg');
    const t = new URL(share.json.url).searchParams.get('t')!;
    const open = await call('GET', `/share/consultations/${c.id}?t=${t}`);
    expect(open.status).toBe(200);
    expect(open.json.prescription.diagnosis).toBe('Gastritis');
    expect(open.json.followUpOn).not.toBeNull();
    expect(JSON.stringify(open.json)).not.toContain('+8801711111111');
    expect((await call('GET', `/share/consultations/${c.id}?t=${'x'.repeat(32)}`)).status).toBe(404);
    expect((await call('GET', `/share/consultations/${c.id}`)).status).toBe(404);
  });
});

describe('a doctor\'s public page', () => {
  it('shows a listed doctor and how many of each star, and nothing a patient wrote', async () => {
    const { d, c } = await visit();
    const empty = await call('GET', `/doctors/${d.id}`);
    expect(empty.status).toBe(200);
    expect(empty.json.stars).toEqual([0, 0, 0, 0, 0]);
    await prisma.consultation.update({ where: { id: c.id }, data: { status: 'COMPLETED', rating: 4, ratedAt: new Date(), review: 'my private words' } });
    const rated = await call('GET', `/doctors/${d.id}`);
    expect(rated.json.stars).toEqual([0, 0, 0, 1, 0]);
    expect(rated.json.id).toBe(d.id);
    expect(JSON.stringify(rated.json)).not.toContain('my private words');
    expect(JSON.stringify(rated.json)).not.toContain('+8801711111111');
  });

  it('says not found for an unknown doctor and one who is not listed', async () => {
    const { d } = await visit();
    expect((await call('GET', '/doctors/nobody')).status).toBe(404);
    await prisma.doctor.update({ where: { id: d.id }, data: { onboardedAt: null } });
    expect((await call('GET', `/doctors/${d.id}`)).status).toBe(404);
  });
});

describe('live updates', () => {
  it('survives someone leaving before the connection is ready', async () => {
    const { patient } = await visit();
    const { ticket } = (await call('POST', '/me/events/ticket', patient)).json;
    const failures: unknown[] = [];
    const note = (e: unknown) => failures.push(e);
    process.on('unhandledRejection', note);
    const stream = await app.get(OrdersController, { strict: false }).stream(ticket);
    stream.subscribe().unsubscribe();
    await new Promise((r) => setTimeout(r, 200));
    process.off('unhandledRejection', note);
    expect(failures).toEqual([]);
  });
});

describe('a doctor photo added by the team', () => {
  it('lets only admins set it, and patients see it', async () => {
    const { doc, d } = await visit();
    const admin = await actor('ADMIN');
    const photoUrl = 'https://images.example.com/doctors/a.jpg';
    expect((await call('PATCH', `/admin/doctors/${d.id}`, doc, { photoUrl })).status).toBe(403);
    expect((await call('POST', '/admin/doctors/photo-upload', doc, { contentType: 'image/jpeg' })).status).toBe(403);
    expect((await call('PATCH', `/admin/doctors/${d.id}`, admin, { photoUrl: 'javascript:alert(1)' })).status).toBe(400);
    expect((await call('PATCH', `/admin/doctors/${d.id}`, admin, { photoUrl })).status).toBe(200);
    expect((await call('GET', `/doctors/${d.id}`)).json.photoUrl).toBe(photoUrl);
  });
});
