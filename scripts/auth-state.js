// Who calls AOTM: a test server's dev user, else Tabula for Foundry VTT's sign-in (same AOTM
// application), else the vault's own sign-in. And the AOTM client that calls as them.
import { currentToken, describeToken } from './auth.js';
import { AotmClient } from './api.js';
import { get } from './settings.js';

export const TABULA = 'tabula-foundry';

/** Tabula's token, when Tabula is on, signed in, and signs in to the same AOTM application. */
export function tabulaToken() {
  if (!game.modules.get(TABULA)?.active) return null;
  try {
    if (String(game.settings.get(TABULA, 'clientId') || '') !== String(get('clientId') || '')) return null;
    const t = game.settings.get(TABULA, 'token');
    return describeToken(t)?.valid ? t : null;
  } catch {
    return null;
  }
}

/** { token | devUser, user, via: 'dev' | 'tabula' | 'own' } or null (not signed in). */
export async function who() {
  const dev = String(get('devUser') || '').trim();
  if (dev) return { devUser: dev, user: dev, via: 'dev' };
  const tab = tabulaToken();
  if (tab) return { token: tab, user: describeToken(tab)?.user || '', via: 'tabula' };
  const own = await currentToken({ issuer: get('issuer'), clientId: get('clientId') });
  const d = describeToken(own);
  if (own && d?.valid) return { token: own, user: d.user, via: 'own' };
  return null;
}

/** The AOTM client of this world's settings. */
export const client = () => new AotmClient(get('api'), { auth: who });

/** Tabula's link of an actor ({seat, character, holder}), or null. */
export function tabulaLinkOf(actorId) {
  if (!game.modules.get(TABULA)?.active) return null;
  try { return game.settings.get(TABULA, 'links')?.[actorId] || null; } catch { return null; }
}

/** The actors Tabula links to an AOTM character id. */
export function tabulaActorsOf(cid) {
  if (!game.modules.get(TABULA)?.active) return [];
  let links = {};
  try { links = game.settings.get(TABULA, 'links') || {}; } catch { /* none */ }
  return Object.entries(links).filter(([, l]) => l?.character === cid).map(([id, l]) => ({ actor: game.actors.get(id), link: l })).filter((x) => x.actor);
}
