import { describe, it, expect } from 'vitest';
import { recordSignin, type D1Like } from './ledger.js';
import type { SigninRecord } from './authorize.js';

const record: SigninRecord = { nsDomain: 'demo.12345.service', ext: '100', rtDomain: 'demo', action: 'allow' };
const NOW = 1_700_000_000_000;

function fakeDb() {
  const runs: { sql: string; binds: unknown[] }[] = [];
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => ({ run: async () => { runs.push({ sql, binds }); return {}; } }),
    }),
  } as unknown as D1Like;
  return { db, runs };
}

describe('recordSignin', () => {
  it('upserts one row keyed by ns_domain+ext with first_seen=last_seen=now', async () => {
    const { db, runs } = fakeDb();
    await recordSignin(db, record, 'current', NOW);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.binds).toEqual(['demo.12345.service', '100', 'demo', NOW, NOW, 'allow', 'current']);
    expect(runs[0]?.sql).toContain(
      'ON CONFLICT(ns_domain, ext) DO UPDATE SET last_seen=excluded.last_seen, count=count+1, rt_domain=excluded.rt_domain, last_action=excluded.last_action, last_basic=excluded.last_basic',
    );
  });

  it('records which Basic slot was used', async () => {
    const { db, runs } = fakeDb();
    await recordSignin(db, record, 'previous', NOW);
    expect(runs[0]?.binds.at(-1)).toBe('previous');
  });

  it('binds nothing request-shaped', async () => {
    const { db, runs } = fakeDb();
    // Extra properties stand in for anything a caller might attach: none of them may reach the database.
    await recordSignin(db, { ...record, password: 'x', ip: '192.0.2.1' } as SigninRecord, 'current', NOW);
    const allowed: unknown[] = [...Object.values(record), 'current', NOW];
    expect(runs[0]?.binds).toHaveLength(7);
    for (const [i, value] of (runs[0]?.binds ?? []).entries()) expect(allowed, `bind ${i}`).toContain(value);
  });
});
