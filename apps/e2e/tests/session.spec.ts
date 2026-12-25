import { expect, test } from '@playwright/test';

const API = 'http://localhost:4000';
const refresh = (refreshToken: string) =>
  fetch(`${API}/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-client': 'native' }, body: JSON.stringify({ refreshToken }) });
const signIn = async () => {
  const res = await fetch(`${API}/auth/demo-login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-client': 'native' }, body: JSON.stringify({ role: 'CUSTOMER' }) });
  return ((await res.json()) as { refreshToken: string }).refreshToken;
};

test('several tabs opening at once all stay signed in', async () => {
  const token = await signIn();
  const all = await Promise.all([1, 2, 3, 4].map(() => refresh(token)));
  expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200]);
  for (const r of all) expect((await refresh(((await r.json()) as { refreshToken: string }).refreshToken)).status).toBe(200);
});

test('an old token is refused once the person has signed out', async () => {
  const token = await signIn();
  const next = ((await (await refresh(token)).json()) as { refreshToken: string }).refreshToken;
  await fetch(`${API}/auth/logout`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-client': 'native' }, body: JSON.stringify({ refreshToken: next }) });
  expect((await refresh(token)).status).toBe(401);
  expect((await refresh(next)).status).toBe(401);
});

test('a token used again later is treated as stolen and ends every copy of that login', async () => {
  test.setTimeout(45_000);
  const token = await signIn();
  const next = ((await (await refresh(token)).json()) as { refreshToken: string }).refreshToken;
  await new Promise((r) => setTimeout(r, 21_000));
  expect((await refresh(token)).status).toBe(401);
  expect((await refresh(next)).status).toBe(401);
});
