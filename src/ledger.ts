/** The optional sign-in ledger: one row per user in D1 (`migrations/0001_sso_signin.sql`). */
import type { SigninRecord } from './authorize.js';

/** Which configured Basic password the request presented. */
export type BasicSlot = 'current' | 'previous';
export type D1Like = Pick<D1Database, 'prepare'>;

// Background writes can arrive out of timestamp order, so "latest" is decided by `last_seen`, not by
// arrival: an older write still counts and can move `first_seen` back, but overwrites nothing else.
// Every right-hand side reads the row as it was before this update.
const UPSERT = `
INSERT INTO sso_signin (ns_domain, ext, rt_domain, first_seen, last_seen, last_action, last_basic)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(ns_domain, ext) DO UPDATE SET
  first_seen  = MIN(first_seen, excluded.first_seen),
  last_seen   = MAX(last_seen, excluded.last_seen),
  count       = count + 1,
  rt_domain   = CASE WHEN excluded.last_seen >= last_seen THEN excluded.rt_domain ELSE rt_domain END,
  last_action = CASE WHEN excluded.last_seen >= last_seen THEN excluded.last_action ELSE last_action END,
  last_basic  = CASE WHEN excluded.last_seen >= last_seen THEN excluded.last_basic ELSE last_basic END
`;

/** Record one successful sign-in. Throws on a database error; the caller must catch it. */
export async function recordSignin(db: D1Like, s: SigninRecord, basic: BasicSlot, now: number): Promise<void> {
  await db.prepare(UPSERT).bind(s.nsDomain, s.ext, s.rtDomain, now, now, s.action, basic).run();
}
