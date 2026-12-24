/** The optional sign-in ledger: one row per user in D1 (`migrations/0001_sso_signin.sql`). */
import type { SigninRecord } from './authorize.js';

/** Which configured Basic password the request presented. */
export type BasicSlot = 'current' | 'previous';
export type D1Like = Pick<D1Database, 'prepare'>;

const UPSERT =
  'INSERT INTO sso_signin (ns_domain, ext, rt_domain, first_seen, last_seen, last_action, last_basic) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
  'ON CONFLICT(ns_domain, ext) DO UPDATE SET last_seen=excluded.last_seen, count=count+1, rt_domain=excluded.rt_domain, last_action=excluded.last_action, last_basic=excluded.last_basic';

/** Record one successful sign-in. Throws on a database error; the caller must catch it. */
export async function recordSignin(db: D1Like, s: SigninRecord, basic: BasicSlot, now: number): Promise<void> {
  await db.prepare(UPSERT).bind(s.nsDomain, s.ext, s.rtDomain, now, now, s.action, basic).run();
}
