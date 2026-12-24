import { WorkerEntrypoint } from 'cloudflare:workers';
import { parseConfig, type Env } from './config.js';
import { domainModes, type ModesResult } from './modes.js';
import { authorize } from './authorize.js';
import { logSafeAttempt } from './login.js';
import { buildDeps } from './clients.js';
import { runDeviceRepair } from './repair.js';
import { recordSignin } from './ledger.js';
import type { CacheLike } from './orgCache.js';

/** Constant-time-ish string compare (avoids trivial early-exit timing on the Basic secret). Intentionally
 *  leaks only credential LENGTH via the length-mismatch fast path below — acceptable for this threat
 *  model (a webhook shared secret compared server-side, not a public password-guessing surface). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Which configured Basic password the request presented, or `null` if neither. Both slots are always
 * compared (no short-circuit), so the response time does not reveal which one matched.
 *
 * `previous` exists for rotation without a cut-over: set SSO_BASIC_PASSWORD_PREVIOUS to the old password
 * and SSO_BASIC_PASSWORD to the new one, give the new one to Ringotel, and both work until Ringotel has
 * switched. Every authenticated request logs `basic: 'previous'` while the old one is still in use, so the
 * log shows when it is safe to delete the previous slot.
 */
function checkBasic(request: Request, user: string, pass: string, previous?: string): 'current' | 'previous' | null {
  const h = request.headers.get('authorization') ?? '';
  if (!h.startsWith('Basic ')) return null;
  let decoded = '';
  try { decoded = atob(h.slice(6)); } catch { return null; }
  const i = decoded.indexOf(':');
  if (i < 0) return null;
  const userOk = safeEqual(decoded.slice(0, i), user);
  const given = decoded.slice(i + 1);
  const cur = safeEqual(given, pass);
  const prev = previous ? safeEqual(given, previous) : false;
  if (!userOk) return null;
  return cur ? 'current' : prev ? 'previous' : null;
}

/**
 * The log-safe identity of a login attempt, for a refusal decided BEFORE `authorize` runs.
 *
 * `authorize` records `attempt` on every outcome it decides, so a bad password is attributable. The
 * refusals above it — misconfigured, bad body, rate-limited — used to record nothing, and a deploy that
 * blanked the config then refused every login for three days with no way to tell afterwards who had
 * tried. Same shaping as `authorize` uses (`logSafeAttempt`): the extension and domain label only if they
 * look like what they claim to be, never the password field in any form.
 *
 * `body` is whatever the request carried; anything that is not an object with a string `username`
 * yields `{}`, so a caller cannot put arbitrary text in the log by sending it as the username.
 */
function attemptOf(body: unknown): { attempt?: ReturnType<typeof logSafeAttempt>; domain?: string } {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const out: { attempt?: ReturnType<typeof logSafeAttempt>; domain?: string } = {};
  if (typeof b.username === 'string' && b.username.trim()) out.attempt = logSafeAttempt(b.username);
  if (typeof b.domain === 'string' && b.domain.trim()) out.domain = logSafeAttempt(`x@${b.domain.trim()}`).domain;
  return out;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok', { status: 200 });

    // Config is parsed BEFORE routing because the accepted paths are themselves configurable
    // (SSO_PATHS) — we can't know whether this request is routable until it's parsed. A misconfig
    // still fails CLOSED (403), never 500; on a broken deploy that now covers unknown paths too,
    // which is the safe direction. `/health` stays above this so a liveness probe never depends on
    // configuration being valid.
    let config;
    try { config = parseConfig(env); } catch (e) {
      // Still attributable. The Basic secret lives in its own bindings and survives a var-only misconfig,
      // so it can gate a best-effort read of the body: only a caller holding the shared secret gets its
      // attempt written to the log, and only the shaped identity is written (`attemptOf`). Without the
      // secret, or on a non-POST, nothing from the request is recorded — the same refusal, less detail.
      let who: ReturnType<typeof attemptOf> = {};
      const bu = env.SSO_BASIC_USER ?? '', bp = env.SSO_BASIC_PASSWORD ?? '';
      if (request.method === 'POST' && bu && bp && checkBasic(request, bu, bp, env.SSO_BASIC_PASSWORD_PREVIOUS)) {
        try { who = attemptOf(await request.json()); } catch { /* unreadable body: nothing to attribute */ }
      }
      console.log(JSON.stringify({ outcome: 'deny', reason: 'misconfigured', error: String((e as Error).message), ...who }));
      return new Response('forbidden', { status: 403 });
    }

    if (!config.paths.includes(url.pathname) || request.method !== 'POST') return new Response('not found', { status: 404 });

    const basicSlot = checkBasic(request, config.basicUser, config.basicPassword, config.basicPasswordPrevious);
    if (!basicSlot) {
      // Logged: without this, someone grinding the webhook's shared secret is invisible in observability.
      console.log(JSON.stringify({ outcome: 'deny', reason: 'bad-basic-auth' }));
      return new Response('unauthorized', { status: 401, headers: { 'www-authenticate': 'Basic' } });
    }

    // Logged only when the OLD password authenticated, so a rotation can be watched without adding a
    // field to every line: once no line carries it, Ringotel has switched and the previous slot can go.
    const log = (line: object): void =>
      console.log(JSON.stringify(basicSlot === 'previous' ? { ...line, basic: 'previous' } : line));

    let input: { username?: unknown; password?: unknown; domain?: unknown };
    try { input = (await request.json()) as typeof input; } catch {
      log({ outcome: 'deny', reason: 'malformed-body' });
      return new Response('forbidden', { status: 403 });
    }
    // TEMPORARY diagnostic (SSO_DIAG_RAW). We only ever read `input.domain`, so if the vendor sends the
    // tenant hint under a different key we would never see it and the log would say "not supplied" while
    // it was in fact supplied elsewhere. This records the body's KEY NAMES and the header names — never a
    // value that could be secret: the password is omitted, the username is shaped log-safe, and only a
    // string `domain` is echoed (it is a tenant identifier, not a credential). Remove once settled.
    if (env.SSO_DIAG_RAW) {
      const b = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
      const headerNames: string[] = [];
      request.headers.forEach((_v, k) => {
        if (k !== 'authorization') headerNames.push(k);
      });
      console.log(
        JSON.stringify({
          diag: 'raw-request',
          bodyKeys: Object.keys(b),
          domainType: typeof b.domain,
          domain: typeof b.domain === 'string' ? b.domain : null,
          username: logSafeAttempt(typeof b.username === 'string' ? b.username : ''),
          headerNames,
        }),
      );
    }
    // (M7) Validate field TYPES explicitly rather than relying on a thrown exception downstream (e.g. a
    // numeric/object `domain` reaching `.toLowerCase()`/`.trim()` calls in authorize.ts/orgBranch.ts).
    // `domain` is OPTIONAL. When Ringotel sends it, it is Ringotel's own ORG domain — the value its
    // sign-in screen asks for; Ringotel does not know the NetSapiens domain and cannot send it. It lets
    // a user type a bare extension (authorize.ts resolves the org domain back to a NetSapiens domain and
    // builds the login from it) and is cross-checked against the authenticated user's tenant. Identity
    // still comes from the NS self-record, never from this field. So: present-and-non-string → 403;
    // absent/null/empty → valid, and `undefined` is what's passed through to `authorize`.
    if (typeof input.username !== 'string' || typeof input.password !== 'string') {
      log({ outcome: 'deny', reason: 'bad-body-fields', ...attemptOf(input) });
      return new Response('forbidden', { status: 403 });
    }
    if (input.domain != null && typeof input.domain !== 'string') {
      log({ outcome: 'deny', reason: 'bad-body-fields', ...attemptOf(input) });
      return new Response('forbidden', { status: 403 });
    }
    if (!input.username.trim() || !input.password) {
      log({ outcome: 'deny', reason: 'empty-credentials', ...attemptOf(input) });
      return new Response('forbidden', { status: 403 });
    }
    // TRIMMED here, not just downstream: a whitespace-only value used to survive as truthy, which made
    // the log record a cross-tenant check as having passed when it had nothing to compare, and gave the
    // rate-limit key below a second spelling of the same tenant.
    const domain = typeof input.domain === 'string' && input.domain.trim() ? input.domain.trim() : undefined;

    // Per-account rate limit (abuse control, not an auth control) — keyed on domain:username so it
    // stops a brute-forcer against one account without throttling all callers behind Ringotel's (or a proxy's)
    // proxy's shared source IPs. Fails OPEN if the binding is absent, and never turns a limiter error
    // into a 500 — a missing/broken binding must not block auth. `domain` may be absent (see above); the
    // key still stays per-account via the username half.
    if (env.SSO_RATE_LIMITER) {
      // Keyed on the USERNAME, which normally already carries the tenant (`<ext>@<label>`) and is the
      // value a brute-forcer iterates against. The body's `domain` is deliberately NOT mixed in there:
      // it is caller-controlled, so varying it would mint a fresh bucket for the same account and defeat
      // the entire point of a per-account limit.
      //
      // The exception is a BARE extension, which carries no tenant — `1045` from every domain would
      // otherwise share one bucket, so a busy tenant would throttle an unrelated one. There the domain
      // IS part of which account is being attacked (it selects the credentials that get checked), so it
      // belongs in the key. A brute-forcer varying it is attacking a different account each time, which
      // is the thing the bucket is supposed to separate.
      // Both halves normalised the same way the pipeline normalises them, so two spellings of one
      // account cannot land in two buckets: an untrimmed domain half let a caller mint a fresh bucket
      // per attempt with nothing but padding, which is the whole limit defeated.
      const rlUser = String(input.username).trim().toLowerCase();
      const rlKey = rlUser.includes('@') ? rlUser : `${(domain ?? '').trim().toLowerCase()}:${rlUser}`;
      try {
        const { success } = await env.SSO_RATE_LIMITER.limit({ key: rlKey });
        if (!success) {
          log({ outcome: 'deny', reason: 'rate-limited', ...attemptOf(input) });
          return new Response('too many requests', { status: 429 });
        }
      } catch (e) {
        // NOT outcome:'allow' — no decision has been made yet; that mislabels rate-limiter faults as
        // successful logins in any `outcome` query.
        log({ outcome: 'error', reason: 'rate-limiter-error', error: String((e as Error).message) });
      }
    }

    try {
      // `caches` is absent in some runtimes (and in unit tests); the cache layer treats that as "no
      // cache" rather than an error. ctx.waitUntil keeps the cache WRITE off the login's response path.
      // `caches.default` is a Workers extension; the WebWorker lib's CacheStorage type does not declare
      // it, hence the narrow cast rather than a lib change.
      const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: CacheLike }).default : undefined;
      const deps = buildDeps(config, fetch, { cache, waitUntil: (p) => ctx.waitUntil(p) });
      const result = await authorize({ username: input.username, password: input.password, domain }, deps);
      log(result.log);
      if (result.status !== 200) return new Response('forbidden', { status: 403 });
      // Optional ledger, in the background. Scheduling it is self-contained: nothing here, a synchronous
      // throw from `waitUntil` included, may reach the outer catch and refuse a login that succeeded.
      if (result.signin && env.SSO_LEDGER) {
        const db = env.SSO_LEDGER, signin = result.signin, now = Date.now();
        const failed = (e: unknown): void => {
          let reason = 'unprintable';
          try { reason = String(e instanceof Error ? e.message : e).slice(0, 200); } catch { /* keep the fallback */ }
          log({ ledger: 'error', reason });
        };
        try {
          ctx.waitUntil(Promise.resolve().then(() => recordSignin(db, signin, basicSlot, now)).catch(failed));
        } catch (e) {
          failed(e);
        }
      }
      // Housekeeping AFTER the response: adds no latency to the login and cannot change its outcome.
      // `runDeviceRepair` never throws, but the waitUntil is still guarded — an unhandled rejection here
      // would be invisible, and this must never be able to disturb a login that already succeeded.
      if (result.repair) {
        const task = result.repair;
        ctx.waitUntil(
          runDeviceRepair(task, deps)
            .then((l) => log(l))
            .catch((e) =>
              log({ housekeeping: 'device-check', result: 'error', error: String((e as Error).message) }),
            ),
        );
      }
      return json(200, result.body);
    } catch (e) {
      // Upstream error messages can embed a slice of a vendor response body. Nothing secret reaches
      // here today (credentials travel in requests, and success bodies are never stringified into
      // errors), but the content is vendor-controlled, so bound it and keep the error type.
      const err = e as Error;
      log({ outcome: 'error', name: err?.name, error: String(err?.message ?? '').slice(0, 200) });
      return new Response('forbidden', { status: 403 }); // fail closed on any unexpected error
    }
  },
};

/**
 * Internal RPC entrypoint: how this deployment treats each named domain's sign-ins.
 *
 * Reachable only through a Cloudflare service binding that names it (`entrypoint: "SsoModes"`), never
 * from the internet, so it needs no Basic secret. It returns the deployment's own decision for domains
 * the caller already knows, and no list of its own: a caller learns nothing it did not ask about.
 * Built so an operator's dashboard can show which domains reactivate users on SSO before it ever
 * deactivates anyone.
 */
export class SsoModes extends WorkerEntrypoint<Env> {
  modes(domains: string[]): ModesResult {
    return domainModes(this.env, Array.isArray(domains) ? domains : []);
  }
}
