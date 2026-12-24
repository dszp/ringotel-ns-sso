import { parseConfig, domainInList, type Env } from './config.js';
import { modeFor, healPermitted, type Mode } from './decide.js';

/**
 * How this deployment treats a domain's sign-ins, as `authorize` would decide it.
 *
 * `reactivates` says whether an SSO sign-in turns a deactivated Ringotel record back on. That is the
 * fact a caller planning to deactivate users needs: `provision` mode with heal blocked still refuses
 * reactivation, so the mode alone does not answer it.
 */
export interface DomainMode {
  mode: 'blocked' | Mode;
  reactivates: boolean;
}

export type ModesResult =
  | { ok: true; modes: Record<string, DomainMode> }
  | { ok: false; reason: 'config' };

/** Caps one call, so a caller cannot make one request walk an unbounded list. */
export const MAX_DOMAINS = 1000;

export function domainModes(env: Env, domains: readonly string[]): ModesResult {
  let config;
  try { config = parseConfig(env); } catch { return { ok: false, reason: 'config' }; }
  const modes: Record<string, DomainMode> = {};
  for (const raw of domains.slice(0, MAX_DOMAINS)) {
    if (typeof raw !== 'string') continue;
    const domain = raw.trim();
    if (!domain) continue;
    if (domainInList(config.blockDomains, domain)) {
      modes[domain] = { mode: 'blocked', reactivates: false };
      continue;
    }
    const mode = modeFor(domain, {
      heal: config.healDomains,
      provision: config.provisionDomains,
      healBlock: config.healBlockDomains,
      provisionBlock: config.provisionBlockDomains,
    });
    const reactivates = mode !== 'validate'
      && healPermitted(domain, { heal: config.healDomains, healBlock: config.healBlockDomains });
    modes[domain] = { mode, reactivates };
  }
  return { ok: true, modes };
}
