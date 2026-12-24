# Changelog

All notable changes to `ringotel-ns-sso` are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.0] — 2026-12-23

### Added
- **Internal domain-mode lookup for other Workers.** The Worker now exports a `SsoModes` RPC
  entrypoint. Another Worker in the same account binds to it with a service binding
  (`"entrypoint": "SsoModes"`) and calls `modes(domains)` to learn, for each domain it names, the mode
  this deployment uses (`blocked`, `provision`, `heal` or `validate`) and whether an SSO sign-in
  reactivates a deactivated Ringotel user (`reactivates`). It answers from the same lists `authorize`
  uses, so the two cannot disagree. It is not reachable from the internet, returns nothing for domains
  the caller did not name, and reports `{ ok: false, reason: "config" }` when the configuration does not
  parse. Nothing changes unless you add a binding. See SETUP.md, "Optional: domain-mode lookup".

## [0.6.0] — 2026-12-23

### Added
- **Optional sign-in ledger.** Add a D1 binding named `SSO_LEDGER` and the Worker keeps one row per user:
  NetSapiens domain, extension, Ringotel domain, first and last sign-in, sign-in count, latest action, and
  which Basic password was used. It records only successful sign-ins, writes in the background, and a
  database error never affects a login. Apply the migration in `migrations/` before you deploy the
  binding. Unset, the Worker behaves as before. See SETUP.md, "Optional: sign-in ledger".

## [0.5.0] — 2026-12-23

### Added
- **Rotate the Basic password without a cut-over.** An optional `SSO_BASIC_PASSWORD_PREVIOUS` secret is
  accepted alongside `SSO_BASIC_PASSWORD`, with the same username. Put the old password there and the new
  one in `SSO_BASIC_PASSWORD`; both work until the caller switches. Log lines from a request that used the
  old password carry `"basic":"previous"`, so you can see when it is safe to delete the previous slot.
  Unset, the Worker behaves exactly as before. See SETUP.md, "Rotating the Basic password".

### Dependencies
- `@dszp/netsapiens-lib` 0.15.2 → 0.15.4, `wrangler` 4.171 → 4.176.
- Dev tooling: TypeScript 7.1, Vitest 5.1.2, Vite 8.4, `@cloudflare/workers-types` 5.20261217.

## [0.4.0] — 2026-11-24

### Changed
- **A typed username works in either spelling.** Under `SSO_LOGIN_FORM=auto`, a username that carries a
  domain is still tried exactly as typed, and if that fails, the other spelling of the same login is
  tried once: `1045@acme.12345.service` falls back to `1045@acme`, and `1045@acme` falls back to the
  full form of the claimed organization's NetSapiens domain when its first label is `acme`. A core whose
  users hold a mix of short and full login names no longer needs each user to know which they have.
  `short` and `full` still pin a single attempt.

### Dependencies
- `@dszp/ringotel-lib` 0.1.4 → 0.1.9 and `wrangler` 4.158 → 4.166.
- Dev tooling moved up a major each: TypeScript 7, Vitest 5 (with Vite 8, now a direct dev dependency
  because Vitest 5 requires it as a peer), and `@cloudflare/workers-types` 5.

## [0.3.1] — 2026-09-14

### Added
- **Every refusal is attributable.** A login refused before the credential check — `misconfigured`,
  `bad-body-fields`, `empty-credentials`, `rate-limited` — now records the same log-safe `attempt`
  (`{ ext, domain }`, password never in any form) that `authorize` already records on the outcomes it
  decides. On `misconfigured` the body is read for it only when the request carries the Basic secret,
  which lives in its own bindings and survives a var-only misconfig. Motivated by a deploy that blanked
  the config and refused every login for three days with no way to tell afterwards who had tried.

### Changed
- The tracked `wrangler.jsonc` now sets `keep_vars: true`, so a deploy from the template uploads code
  and leaves the vars already live on the script in place instead of replacing them with blanks. The
  `deploy` script is replaced by `deploy:prod`, which deploys `wrangler.local.jsonc`. A plain
  `wrangler deploy` of the template on 2026-09-10 blanked a live deployment's vars and every login was
  refused as misconfigured until it was redeployed from the local config.

## [0.3.0] — 2026-09-10

### Added

- **A NetSapiens user hidden from the domain directory is no longer auto-provisioned an app account.**
  Clearing *List in Directory* on a user (`directory-name-visible-in-list-enabled: "no"`) is an operator
  saying *this is not a person you look up* — the same statement the shared-mailbox name patterns and the
  extension exclusions already encode, and the one signal that is maintained per user rather than guessed
  from a name. It is now a **soft** exclusion, so it gates creation only: somebody who already has a
  Ringotel record still signs in, and is still healed.

  `RINGOTEL_UNLISTED_USERS=ignore` turns the rule off for deployments that hide real staff from the
  directory for privacy and still want them to get an app. A self-record that does not carry the field at
  all is **not** treated as hidden — unknown is not "no", or a core that omits the field would refuse
  every new app account at once and look like a licensing fault.

  Requires `@dszp/netsapiens-lib` 0.11.0, where the rule itself lives, so this Worker and the companion
  portal grade the same user the same way.

- **`AGENTS.md` — the deployment procedure, written for a coding agent.** Increasingly the person
  deploying this Worker is delegating it to one, and `SETUP.md` is organised as a reference: an agent can
  read every setting and still get the *order* wrong, which is the part that must not be improvised. The
  new file carries the sequence, the five decisions it must bring to the operator rather than answer
  itself, and the prohibitions that cost money or lock people out — with every setting's meaning left in
  `SETUP.md` behind a link, so there is still one source of truth per fact.

  It opens by refusing to start: the SSO integration is configured by Ringotel support, so a procedure
  beginning with `pnpm install` sends someone down a path that cannot complete.

### Fixed (documentation)

- **`SETUP.md` no longer claims every NetSapiens domain carries a territory suffix.** Domain-valued
  settings take the domain **exactly as your server stores it**, often — but not always — suffixed. Bare
  domains (`example`, no suffix) are real and common on domains created before a reseller became a
  white-label partner, and **a NetSapiens domain cannot be renamed afterwards**, so they persist. The old
  wording told you to write the "full form with its territory suffix", which on such a server produces a
  value that matches nothing, and separately claimed the label inside a `username` "will never equal" the
  domain — on a bare-domain server it does. It still must not be *derived from* the username: when the two
  match, that is a coincidence, not a rule.
- **The endpoint URL is documented as yours to supply**, rather than something to discover from Ringotel.
  You choose it for a new integration (`/authorize` by default) and hand it over with the Basic
  credential; it is only an unknown when an integration already exists, and then the cheaper fix is adding
  that path to `SSO_PATHS`. Also records that PRO can be enabled per organization and generally carries an
  additional per-user cost.

## [0.2.2] — 2026-07-27

### Changed

- **A first-time provision now replaces the SIP password of a softphone device that already existed.**
  Finding a `<ext><suffix>` device during provisioning means it came from somewhere else, and reusing its
  stored password leaves whatever else holds it able to register as the same address-of-record. Both
  clients then register, the most recent wins, and they trade the registration back and forth —
  intermittent call failures with nothing obviously wrong in either system.

  **Sign-in healing deliberately does not rotate.** Heal runs on every login, so rotating there would churn
  the credential continuously and could race a re-registration. Rotation is also best-effort: if it fails —
  including on a NetSapiens release without the device update endpoint — provisioning still succeeds using
  the existing password, and the outcome is recorded in the log as `sipRotated` / `sipRotateError`.

- **Device orchestration now comes from `@dszp/netsapiens-lib` (0.1.6) instead of a local copy.** This
  worker and the portal backend both provision the same softphone device for the same extension, and two
  hand-maintained implementations disagreeing about whether to reuse or replace a credential is exactly the
  drift that caused sign-in failures before. One implementation, one set of tests.

### Added

- **The raw-request diagnostic (`SSO_DIAG_RAW`) is now part of the repository.** It was previously carried
  as an out-of-tree patch, so the deployed worker did not match any commit. It is unchanged in behaviour —
  flag-gated, off by default, evaluated after Basic auth, and it logs header *names* and body *keys* only,
  never a value and never a credential.

## [0.2.1] - 2026-07-22

### Added

- **Failed logins now record what was attempted.** Every log line carries an `attempt` object with the
  extension and domain the caller typed — on a refusal that is the only identity available, since no
  self-record was ever read, which previously made "who is failing, and against which tenant?"
  unanswerable from the logs.

  Both halves are shape-checked before being recorded — the extension half must be username-shaped, the
  domain half hostname-shaped, and anything else becomes `other(len=N)`. The username field is where
  people occasionally type their password by mistake, and a password in a searchable log store is a worse
  outcome than a missing diagnostic. A filter, not a proof: a short all-alphanumeric password would still
  be recorded, while tightening further would start rejecting real usernames. The password field itself is
  never logged in any form.

## [0.2.0] - 2026-07-22

### Added

- **Users can sign in with just their extension.** Ringotel's sign-in screen asks for an organization
  domain; when the SSO request carries it, a `username` of a bare extension (`101`) is resolved into the
  NetSapiens login it stands for, instead of being rejected as not a username. The organization domain is
  looked up against Ringotel's own org/branch data to find the NetSapiens domain bound to it, and the
  login is built from that — `<ext>@<first label>` first, then `<ext>@<full domain>`, configurable via
  `SSO_LOGIN_FORM`. `101@example` keeps working exactly as before and needs no lookup.

  This matters because **Ringotel does not know your NetSapiens domain and cannot send it** — the only
  tenant hint available is its own organization domain, so nothing else could turn an extension into a
  login. A bare extension with no organization domain is refused before any NetSapiens call: an extension
  is not globally unique, and any guess would be a guess about whose account to open.

  New: `SSO_RT_DOMAIN_MAP`, explicit organization-domain → NetSapiens-domain overrides, for a branch whose
  domain differs from its org's and for an organization domain that answers for more than one branch
  address (which the lookup refuses rather than resolving to a guess).

### Changed

- **The `domain` field in the request is now understood as the Ringotel organization domain.** It was
  previously compared only against the NetSapiens domain, so a request carrying Ringotel's own value —
  the one it is actually able to send — would have been refused as a cross-tenant attempt. The
  cross-tenant guard still refuses a value naming another tenant, before any write and before any Ringotel
  user is read; it now accepts the organization domain, the full NetSapiens domain, that domain's first
  label, or an `SSO_RT_DOMAIN_MAP` entry, since all of those name the same tenant. Accepting the first
  label does make two domains sharing one label indistinguishable *to the guard* — every read and write
  still uses the domain NetSapiens attached to the verified credential, so nothing downstream is affected.
  An organization with no Ringotel domain configured skips the check rather than denying, so enabling the
  field cannot become an outage for a tenant whose data could never have satisfied it.
- The per-account rate-limit key includes the organization domain when the username is a bare extension.
  A bare extension carries no tenant, so `101` from every domain would otherwise share one bucket and a
  busy tenant could throttle an unrelated one. Both halves are normalised, so casing or padding cannot
  split one account across buckets; note the domain half is caller-supplied, so two spellings that mean
  the same tenant are still two buckets.
- A branch address carrying a `:port` (a SIP destination, which a NetSapiens domain never is) resolves to
  the domain without it, instead of carrying the port into a login username or making one address look
  like two.

### Security

- **The Ringotel organization list is cached briefly** (`SSO_ORG_CACHE_TTL`, default 60s, `0` disables).
  Resolving a bare extension reads it before the caller's NetSapiens credentials are checked, so an
  unauthenticated flood could otherwise drive that read onto the Ringotel AdminAPI at request rate — and a
  throttled API key fails every login, not just the abusive ones. Branch and user reads stay live. The key
  is namespaced by a hash of the API token, so two Workers sharing a zone cannot read each other's fleet.
- The per-account rate-limit key is now normalised on both halves. Previously the caller-supplied domain
  half was not trimmed, so padding alone minted a fresh bucket per attempt against the same account.

## [0.1.3] - 2026-07-22

### Changed

- **The email-precondition waiver now rides the shared eligibility engine instead of being
  re-implemented here.** `@dszp/netsapiens-lib` 0.1.5 gained `EligContext.emailNotRequired`, so this
  worker passes the flag rather than overriding `activatable` after the call. Same rule, same narrow
  scope — only the email check is waived, so a precondition added to the library later is not silently
  bypassed with it — but the verdict is now produced by one implementation shared with the other
  consumer of that engine, which is the point: identical inputs can no longer yield different answers.
  `requireEmail` / `sendActivationEmail` still decide *when* the flag is passed; behavior is unchanged.
  Waiver logging keys off the library's `EligResult.emailWaived`.
- Requires `@dszp/netsapiens-lib` **^0.1.5**.

## [0.1.2] - 2026-07-20

### Fixed

- `SSO_BLOCK_EXTS_BY_DOMAIN`'s `remove` used exact-string subtraction while the block list matched with
  wildcards, so the two features silently didn't compose: a global `90*` with a per-domain
  `remove: ["900"]` left 900 blocked on the domain meant to be exempt — no error, no log, just denied
  logins. Both sides now use the same matcher, in either direction.
- A blocked extension was refused for the `heal` action outright. But `heal` is also the action for an
  `ambiguous` verdict — a healthy record beside a tombstone, needing only a de-duplication and no
  device — so a working user could be denied a login, which this feature explicitly promises not to do.
  Heal now runs with device creation disabled and denies only if a device would actually be required.
- A repair skipped because of the extension blocklist was logged identically to one skipped because the
  domain isn't repair-enabled. `extBlocked` is now recorded on every path.
- The per-domain override parser accepted unknown keys and the same value in both `add` and `remove`,
  both of which silently blocked nothing — failing open. Both are now startup errors.

### Changed

- Narrowed the seeded `GENERAL` matcher to `GENERAL VOICEMAIL` and `GENERAL MAILBOX`. Being a substring
  match, bare `GENERAL` also caught a staffed "General Manager" — and a soft exclusion at verdict `none`
  resolves to a denial, so the cost was a refused login for a real person rather than a skipped
  auto-create. Same reasoning that already ruled out bare `CONF`.

## [0.1.1] - 2026-07-20

### Added

- `SSO_BLOCK_EXTS` and `SSO_BLOCK_EXTS_BY_DOMAIN` — extensions that must never gain a softphone device.
  Unlike the soft `RINGOTEL_EXCLUDE_EXTS` rule, which gates auto-creation only and still permits heal and
  repair, this blocks **every** device-creating path. It does not refuse the login, so an extension that
  already has a working record keeps working. Prefix wildcards (`90*`) and per-domain `add`/`remove` are
  supported, so "blocked everywhere except one domain" is expressible.

### Changed

- Widened the seeded soft-exclusion name list used when `RINGOTEL_EXCLUDE_NAMES` is not set, to
  `SHARED`, `SHARED VOICEMAIL`, `VOICEMAIL`, `FAX`, `GENERAL VOICEMAIL`, `GENERAL MAILBOX`,
  `CONFERENCE`, `CONF RM`, `CONF ROOM`, `ROUTING` — the usual shapes of non-human extensions that
  shouldn't silently become billable app seats on first login.

  The matcher is substring and case-insensitive, which drives the choices: bare `VOICEMAIL` already
  subsumes the two longer voicemail entries, which are kept only to show that a more specific matcher
  can be listed. `CONFERENCE` is spelled out rather than `CONF`, which would also match surnames, with
  `CONF RM` and `CONF ROOM` covering the abbreviations it misses.

  These are **soft** exclusions: creation-only and overridable, so an existing user is never blocked
  from signing in. Set `RINGOTEL_EXCLUDE_NAMES` to replace the list, or to empty to disable name
  exclusions entirely.

## [0.1.0] - 2026-07-20

Initial release.

### Added

- **Ringotel SSO "authenticate" webhook for NetSapiens.** A Cloudflare Worker that verifies a login
  against NetSapiens and tells Ringotel whether to bind the session. `POST` (path configurable),
  Basic auth, `{username, password}` in — `domain` is accepted but optional — and
  `{extension, authname, domain}` or `403` out. `GET /health` is an unauthenticated liveness check.
- **Identity comes only from NetSapiens.** The end user's own credentials are verified with an OAuth
  password grant, and the extension and domain are then read from *their own* self-record
  (`GET /domains/~/users/~`) using *their own* token — never from the request body, and never with an
  administrative identity. A caller cannot act on a domain other than their own.
- **Fail-closed throughout.** Misconfiguration, malformed input, upstream errors and unexpected throws
  all deny. There is no path that returns a 500, and none that allows on error.
- **Four interventions, opted into per domain.** `validate` (default, never writes) allows a login only
  when a clean active record already exists; `heal` reactivates an inactive record and dedups duplicates;
  `provision` just-in-time creates and activates a missing one; and `repair` recreates a missing
  softphone device *after* the response is sent, so it never adds latency to a login. Each is gated by
  an allowlist (`*` / CSV / empty ⇒ off) paired with a blocklist that always wins, plus
  `SSO_BLOCK_DOMAINS` to refuse a domain's logins outright.
- **Pay on first login.** Provisioning means a Ringotel seat is created when someone actually signs in,
  rather than being bought in advance for users who never do.
- **Eligibility gates creation only.** System/service users and non-3–4-digit extensions can never be
  auto-created; name patterns and per-domain lists are configurable. `SSO_REQUIRE_EMAIL` decides whether
  an email address is a prerequisite, defaulting to "only when an activation email will be sent".
- **Silent by default.** `SSO_SEND_ACTIVATION_EMAIL` is off, because a user who arrived through SSO is
  already signed in and has no use for an emailed app password. Set it truthy to restore the email.
- **Two write-identity options** for device/user writes — `NS_ADMIN_USER` + `NS_ADMIN_PASS` (OAuth'd via
  the master key), or a static `NS_API_KEY`. An Office-Manager-scoped identity works for a
  single-domain deployment.
- **Runs behind a proxy or directly.** `SSO_PATHS` accepts a list, so one deployment can answer on both
  an existing webhook path and `/authorize` at once — moving traffic becomes a DNS change with an
  instant rollback rather than a coordinated cutover.
- Built entirely on the published [`@dszp/netsapiens-lib`](https://www.npmjs.com/package/@dszp/netsapiens-lib)
  and [`@dszp/ringotel-lib`](https://www.npmjs.com/package/@dszp/ringotel-lib) — no dependency on any
  private repository. This Worker owns composition and policy; the libraries own the primitives.

### Known limitations

- **The optional `SSO_RATE_LIMITER` binding was observed not enforcing** on at least one Cloudflare
  account — present, but returning success for every call with no `429` ever issued. The check fails
  open by design, so a non-enforcing binding is completely silent. Verify it works on your account
  before treating it as a control.
- **Repair runs after the response**, so there is a brief window in which a login has succeeded but the
  device does not yet exist. Measured at under five seconds and self-correcting; see `ARCHITECTURE.md`
  for why running it inline was rejected.
- `SSO_REQUIRE_EMAIL` and `SSO_SEND_ACTIVATION_EMAIL` are deployment-wide; they have no per-domain
  override.

[Unreleased]: https://github.com/dszp/ringotel-ns-sso/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/dszp/ringotel-ns-sso/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/dszp/ringotel-ns-sso/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/dszp/ringotel-ns-sso/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/dszp/ringotel-ns-sso/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/dszp/ringotel-ns-sso/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/dszp/ringotel-ns-sso/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/dszp/ringotel-ns-sso/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/dszp/ringotel-ns-sso/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/dszp/ringotel-ns-sso/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/dszp/ringotel-ns-sso/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/dszp/ringotel-ns-sso/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/dszp/ringotel-ns-sso/releases/tag/v0.1.0
