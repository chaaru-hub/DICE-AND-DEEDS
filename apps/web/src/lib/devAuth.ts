import { DEV_PLAYERS } from '@dnd/shared';

/**
 * LOCAL TESTING ONLY. With VITE_DEV_FAKE_AUTH=1 in dev mode (and DEV_FAKE_AUTH=1
 * on the game server), each browser tab can play as a demo player, so one
 * person can test a multiplayer game in several tabs. Never on in a build.
 */
export const devAuthEnabled: boolean = import.meta.env.DEV && import.meta.env.VITE_DEV_FAKE_AUTH === '1';

export const DEV_NAMES: readonly string[] = Object.keys(DEV_PLAYERS);

const KEY = 'dnd:dev-player';

/** Per tab (sessionStorage), so two tabs can be two players. */
export function getDevPlayer(): string | null {
  if (!devAuthEnabled) return null;
  const name = sessionStorage.getItem(KEY);
  return name && DEV_NAMES.includes(name) ? name : null;
}

export function setDevPlayer(name: string | null): void {
  if (!devAuthEnabled) return;
  if (name && DEV_NAMES.includes(name)) sessionStorage.setItem(KEY, name);
  else sessionStorage.removeItem(KEY);
  window.dispatchEvent(new Event('dnd:dev-player'));
}
