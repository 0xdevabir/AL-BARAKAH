import { beforeEach, describe, expect, it } from 'vitest';
import { clearQueries, invalidate, load } from './query.js';

/** A server whose answers are let go one at a time. */
function server() {
  const waiting: { yes: (v: string) => void; no: (e: Error) => void }[] = [];
  const tick = () => new Promise((r) => setTimeout(r));
  return {
    fetch: () => new Promise<string>((yes, no) => waiting.push({ yes, no })),
    asked: async () => { await tick(); return waiting.length; },
    answer: async (v: string) => { await tick(); waiting.shift()!.yes(v); await tick(); },
    fail: async () => { await tick(); waiting.shift()!.no(new Error('down')); await tick(); },
  };
}

beforeEach(() => clearQueries());

describe('load', () => {
  it('shares one request between everyone who asks at once', async () => {
    const s = server();
    const both = Promise.all([load('/a', s.fetch), load('/a', s.fetch)]);
    expect(await s.asked()).toBe(1);
    await s.answer('one');
    expect(await both).toEqual(['one', 'one']);
  });

  it('asks again when something changed while the answer was on its way', async () => {
    const s = server();
    const got = load('/orders/1', s.fetch);
    await s.asked();
    invalidate('/orders/1');
    await s.answer('collecting');
    expect(await s.asked()).toBe(1);
    await s.answer('on the way');
    expect(await got).toBe('on the way');
    expect(await s.asked()).toBe(0);
  });

  it('asks again for a caller who has just saved something', async () => {
    const s = server();
    void load('/a', s.fetch);
    await s.asked();
    const mine = load('/a', s.fetch, true);
    await s.answer('before the save');
    await s.answer('after the save');
    expect(await mine).toBe('after the save');
  });

  it('can be asked again after a failure', async () => {
    const s = server();
    const bad = load('/a', s.fetch).catch((e: Error) => e.message);
    await s.fail();
    expect(await bad).toBe('down');
    const good = load('/a', s.fetch);
    await s.answer('back');
    expect(await good).toBe('back');
  });

  it('does not hand the last person\'s request to the next one after signing out', async () => {
    const s = server();
    const theirs = load('/me', s.fetch);
    await s.asked();
    clearQueries();
    const mine = load('/me', s.fetch);
    expect(await s.asked()).toBe(2);
    await s.answer('first person');
    await s.answer('second person');
    expect(await theirs).toBe('first person');
    expect(await mine).toBe('second person');
  });
});
