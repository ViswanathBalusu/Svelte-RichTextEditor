// `auth.refresh` counts against the connection's message limit (BE-030), so a scenario that keeps
// the connection busy can be answered with `rate_limited`: the kit retries it as it retries a
// refused commit (core.channel.page failed once on the hosted CI because it did not).
import { describe, expect, it } from 'vitest';
import { refreshedWithRetry } from '../src/profiles/support.ts';
import type { Wire } from '../src/wire.ts';

const limited = {
  t: 'error',
  d: { code: 'rate_limited', message: 'the connection limit is reached', retryAfterMs: 1 },
};
const ok = { t: 'auth.ok', d: { tokenExp: '2026-11-28T10:00:00.000Z' } };

function wireOf(replies: unknown[]): { wire: Wire; sent: number } {
  const state = { wire: null as unknown as Wire, sent: 0 };
  state.wire = {
    request: async () => {
      state.sent++;
      return { reply: replies.shift() };
    },
  } as unknown as Wire;
  return state;
}

describe('refreshedWithRetry', () => {
  it('asks again after rate_limited and returns the auth.ok', async () => {
    const w = wireOf([limited, limited, ok]);
    expect((await refreshedWithRetry(w.wire, 'tok', 'refresh')).t).toBe('auth.ok');
    expect(w.sent).toBe(3);
  });

  it('fails at once on any other error, naming its code', async () => {
    const w = wireOf([
      {
        t: 'error',
        d: { code: 'forbidden', message: 'the token is for another user', retryAfterMs: undefined },
      },
    ]);
    await expect(refreshedWithRetry(w.wire, 'tok', 'refresh')).rejects.toThrow(/forbidden/);
    expect(w.sent).toBe(1);
  });

  it('gives up when the server never lets the refresh through', async () => {
    const w = wireOf(Array.from({ length: 5 }, () => limited));
    await expect(refreshedWithRetry(w.wire, 'tok', 'refresh', 5)).rejects.toThrow(/rate_limited/);
    expect(w.sent).toBe(5);
  });
});
