import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import 'reflect-metadata';
import { createPrisma, type PrismaClient } from '@albarakah/database';
import { createNestApp, loadEnv, TokenService } from '@albarakah/nest-common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';

let app: NestFastifyApplication;
let prisma: PrismaClient;
let tokens: TokenService;
let zoneId: string;
let categoryId: string;

const uniq = () => randomUUID().replaceAll('-', '').slice(0, 12);
let phoneSeq = 0;
const nextPhone = () => `+88017${String(Date.now() % 100_000_000).padStart(8, '0').slice(0, 5)}${String(phoneSeq++ % 1000).padStart(3, '0')}`;

interface Actor { id: string; auth: string }

async function actor(role: 'CUSTOMER' | 'ADMIN' | 'RIDER' | 'DOCTOR', mfa = role === 'ADMIN'): Promise<Actor> {
  const u = await prisma.user.create({ data: { phone: nextPhone(), name: `${role} ${uniq()}`, role } });
  return { id: u.id, auth: `Bearer ${await tokens.sign({ id: u.id, role, mfa })}` };
}

async function call(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, who?: Actor, body?: object) {
  const res = await app.inject({ method, url, headers: who ? { authorization: who.auth } : {}, ...(body ? { payload: body } : {}) });
  let json: any = null;
  try { json = res.json(); } catch { /* redirects and HTML have no JSON body */ }
  return { status: res.statusCode, json, headers: res.headers };
}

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
  const tag = uniq();
  zoneId = (await prisma.zone.create({ data: { name: `Zone ${tag}`, deliveryFeePoisha: 4000 } })).id;
  categoryId = (await prisma.category.create({ data: { name: `Cat ${tag}`, slug: `cat-${tag}` } })).id;
});

afterAll(async () => {
  await app?.close();
  await prisma?.$disconnect();
});

describe('core health', () => {
  it('reports ok', async () => {
    const { status, json } = await call('GET', '/health');
    expect(status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.service).toBe('core');
  });

  it('lists zones for signed-in customers', async () => {
    const who = await actor('CUSTOMER');
    const { status, json } = await call('GET', '/zones', who);
    expect(status).toBe(200);
    expect(Array.isArray(json)).toBe(true);
    expect(json.some((z: { id: string }) => z.id === zoneId)).toBe(true);
  });

  it('lists categories publicly', async () => {
    const { status, json } = await call('GET', '/categories');
    expect(status).toBe(200);
    expect(json.some((c: { id: string }) => c.id === categoryId)).toBe(true);
  });
});

describe('refunding an order', () => {
  it('is listed until it is paid back, and a repeated bKash callback cannot undo it', async () => {
    const admin = await actor('ADMIN');
    const customer = await actor('CUSTOMER');
    const tag = uniq();
    const order = await prisma.order.create({
      data: {
        code: `T-${tag}`.toUpperCase(), customerId: customer.id, idempotencyKey: tag, type: 'NORMAL', zoneId, emergencyFeePoisha: 0, status: 'FAILED', paymentMethod: 'BKASH', paymentStatus: 'PAID',
        addressSnapshot: { line: 'House 1' }, subtotalPoisha: 10_000, deliveryFeePoisha: 4000, totalPoisha: 14_000, riderPayoutPoisha: 3000, promisedBy: new Date(),
      },
    });
    const payment = await prisma.payment.create({
      data: { purpose: 'ORDER', userId: customer.id, orderId: order.id, amountPoisha: 14_000, status: 'PAID', trxId: `TRX${tag}`, providerPaymentId: `fake_${tag}` },
    });
    const due = async () => ((await call('GET', `/admin/orders?refund=1&q=${order.code}`, admin)).json as { id: string }[]).length;
    expect(await due()).toBe(1);
    // Each range is cached for 20 seconds on its own, so before and after read different ones.
    const before = (await call('GET', '/admin/dashboard?days=7', admin)).json.kpis.orderRefunds;
    expect((await call('POST', `/payments/${payment.id}/refund`, customer)).status).toBe(403);
    expect((await call('POST', `/payments/${payment.id}/refund`, admin)).status).toBe(201);
    expect(await due()).toBe(0);
    expect((await call('GET', '/admin/dashboard?days=30', admin)).json.kpis.orderRefunds).toBe(before - 1);

    await call('GET', `/payments/bkash/callback?paymentID=${payment.providerPaymentId}&status=success`);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('REFUNDED');
    const again = await call('PATCH', `/admin/orders/${order.id}/status`, admin, { to: 'ASSIGNED', riderId: (await actor('RIDER')).id });
    expect(again.json.code ?? again.json.error?.code, JSON.stringify(again.json)).toBe('ORDER_REFUNDED');
  });
});
