import { describe, expect, it } from 'vitest';
import { createTokenVerifier, DEV_PLAYERS, devAuthAllowed } from '../src/auth';
import { createServiceClient } from '../src/db/gameDb';
import { toGameAction } from '../src/socket';
import { silentLogger } from '../src/logger';

describe('toGameAction (browser input is untrusted)', () => {
  it('accepts known moves', () => {
    expect(toGameAction({ type: 'roll' })).toEqual({ type: 'roll' });
    expect(toGameAction({ type: 'build', space: 39 })).toEqual({ type: 'build', space: 39 });
  });

  it('rejects anything else', () => {
    for (const junk of [null, 'roll', 42, {}, { type: 'win_game' }, { type: 'build' }, { type: 'build', space: 40 }, { type: 'mortgage', space: 1.5 }, { type: 'mortgage', space: '3' }]) {
      expect(toGameAction(junk)).toBeNull();
    }
  });

  it('drops extra fields', () => {
    expect(toGameAction({ type: 'roll', dice: [6, 6] })).toEqual({ type: 'roll' });
  });
});

describe('demo-player sign-in for local testing', () => {
  // The service client is never called for dev tokens or empty tokens.
  const client = createServiceClient('http://db.invalid', 'unused', () => Promise.reject(new Error('no network in tests')));

  it('is off unless DEV_FAKE_AUTH=1, and never in production', () => {
    expect(devAuthAllowed({})).toBe(false);
    expect(devAuthAllowed({ DEV_FAKE_AUTH: '1' })).toBe(true);
    expect(devAuthAllowed({ DEV_FAKE_AUTH: '1', NODE_ENV: 'production' })).toBe(false);
  });

  it('when off, dev tokens are refused', async () => {
    const verify = createTokenVerifier(client, silentLogger, false);
    expect(await verify('dev:mira')).toBeNull();
  });

  it('when on, only the five demo players are accepted', async () => {
    const verify = createTokenVerifier(client, silentLogger, true);
    expect(await verify('dev:mira')).toBe(DEV_PLAYERS.mira);
    expect(await verify('dev:CHAARU_08')).toBeNull();
    expect(await verify('dev:')).toBeNull();
  });
});
