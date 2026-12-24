import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import migration from '../migrations/0001_sso_signin.sql?raw';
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
  it('binds ns_domain, ext, rt_domain, first_seen=last_seen=now, action and slot', async () => {
    const { db, runs } = fakeDb();
    await recordSignin(db, record, 'current', NOW);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.binds).toEqual(['demo.12345.service', '100', 'demo', NOW, NOW, 'allow', 'current']);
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

/** The real migration and the real statement, against an in-memory SQLite (the engine D1 runs). */
function sqliteDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  const db = {
    prepare: (sql: string) => ({
      bind: (...binds: unknown[]) => ({ run: async () => sqlite.prepare(sql).run(...binds) }),
    }),
  } as unknown as D1Like;
  const rows = () => sqlite.prepare('SELECT * FROM sso_signin ORDER BY ns_domain, ext').all();
  return { db, rows };
}

describe('recordSignin against the migrated table', () => {
  const older: SigninRecord = { ...record, rtDomain: 'older', action: 'provision' };
  const newer: SigninRecord = { ...record, rtDomain: 'newer', action: 'heal' };
  const newest = {
    ns_domain: 'demo.12345.service', ext: '100', rt_domain: 'newer',
    first_seen: NOW, last_seen: NOW + 100, count: 2, last_action: 'heal', last_basic: 'current',
  };

  it('writes arriving in order leave the latest sign-in on the row', async () => {
    const { db, rows } = sqliteDb();
    await recordSignin(db, older, 'previous', NOW);
    await recordSignin(db, newer, 'current', NOW + 100);
    expect(rows()).toEqual([newest]);
  });

  it('an older write arriving late counts and moves first_seen back, without overwriting the latest', async () => {
    const { db, rows } = sqliteDb();
    await recordSignin(db, newer, 'current', NOW + 100);
    await recordSignin(db, older, 'previous', NOW);
    expect(rows()).toEqual([newest]);
  });

  it('two sign-ins in the same millisecond take the later arrival', async () => {
    const { db, rows } = sqliteDb();
    await recordSignin(db, older, 'previous', NOW);
    await recordSignin(db, newer, 'current', NOW);
    expect(rows()).toEqual([{ ...newest, last_seen: NOW }]);
  });

  it('keeps one row per user', async () => {
    const { db, rows } = sqliteDb();
    await recordSignin(db, record, 'current', NOW);
    await recordSignin(db, { ...record, ext: '101' }, 'current', NOW);
    expect(rows().map((r) => [r.ext, r.count])).toEqual([['100', 1], ['101', 1]]);
  });
});
