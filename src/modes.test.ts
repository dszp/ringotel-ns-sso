import { describe, it, expect } from 'vitest';
import { domainModes, MAX_DOMAINS } from './modes.js';
import { SsoModes } from './worker.js';
import type { Env } from './config.js';

const BASE: Env = {
  SSO_BASIC_USER: 'ringotel', SSO_BASIC_PASSWORD: 'pw',
  NS_SERVER: 'api.example.com', NS_OAUTH_CLIENT_ID: 'c', NS_OAUTH_CLIENT_SECRET: 's',
  RINGOTEL_API_KEY: 'rt', NS_API_KEY: 'nst',
};
const modes = (env: Partial<Env>, domains: string[]) => {
  const r = domainModes({ ...BASE, ...env }, domains);
  if (!r.ok) throw new Error('config');
  return r.modes;
};

describe('domainModes', () => {
  it('reports each mode the way authorize selects it', () => {
    const m = modes({
      SSO_PROVISION_DOMAINS: 'p.1.service', SSO_HEAL_DOMAINS: 'h.1.service,p.1.service',
      SSO_BLOCK_DOMAINS: 'b.1.service',
    }, ['p.1.service', 'h.1.service', 'v.1.service', 'b.1.service']);
    expect(m).toEqual({
      'p.1.service': { mode: 'provision', reactivates: true },
      'h.1.service': { mode: 'heal', reactivates: true },
      'v.1.service': { mode: 'validate', reactivates: false },
      'b.1.service': { mode: 'blocked', reactivates: false },
    });
  });

  it('provision with heal blocked does not reactivate', () => {
    const m = modes({ SSO_PROVISION_DOMAINS: '*', SSO_HEAL_DOMAINS: '*', SSO_HEAL_BLOCK_DOMAINS: 'x.1.service' }, ['x.1.service']);
    expect(m['x.1.service']).toEqual({ mode: 'provision', reactivates: false });
  });

  it('provision without heal listed does not reactivate', () => {
    const m = modes({ SSO_PROVISION_DOMAINS: 'x.1.service' }, ['x.1.service']);
    expect(m['x.1.service']).toEqual({ mode: 'provision', reactivates: false });
  });

  it('a blocked provision falls through to heal', () => {
    const m = modes({ SSO_PROVISION_DOMAINS: '*', SSO_PROVISION_BLOCK_DOMAINS: 'x.1.service', SSO_HEAL_DOMAINS: '*' }, ['x.1.service']);
    expect(m['x.1.service']).toEqual({ mode: 'heal', reactivates: true });
  });

  it('matches case-insensitively and keys by the trimmed name asked for', () => {
    const m = modes({ SSO_HEAL_DOMAINS: 'Demo.1.service' }, ['  demo.1.SERVICE ']);
    expect(m).toEqual({ 'demo.1.SERVICE': { mode: 'heal', reactivates: true } });
  });

  it('skips blanks and non-strings, and caps the list', () => {
    const many = Array.from({ length: MAX_DOMAINS + 5 }, (_, i) => `d${i}.1.service`);
    const m = modes({}, ['', '   ', 7 as unknown as string, ...many]);
    // The cap counts entries as given, so the three bad ones use up three slots.
    expect(Object.keys(m)).toHaveLength(MAX_DOMAINS - 3);
    expect(m['']).toBeUndefined();
    expect(m[`d${MAX_DOMAINS - 3}.1.service`]).toBeUndefined();
  });

  it('a broken configuration reports config, not a guess', () => {
    expect(domainModes({ ...BASE, NS_SERVER: '' } as Env, ['a.1.service'])).toEqual({ ok: false, reason: 'config' });
  });
});

describe('SsoModes entrypoint', () => {
  it('answers from its env and tolerates a non-array', () => {
    const ep = new SsoModes({} as never, { ...BASE, SSO_HEAL_DOMAINS: 'a.1.service' });
    expect(ep.modes(['a.1.service'])).toEqual({ ok: true, modes: { 'a.1.service': { mode: 'heal', reactivates: true } } });
    expect(ep.modes(null as unknown as string[])).toEqual({ ok: true, modes: {} });
  });
});
