// The module's settings. World settings are where AOTM is (nothing secret: every player's client
// reads them); client settings stay in this browser (the sign-in).
export const MODULE = 'aotm-character-vault';
export const DEFAULTS = {
  // AOTM's API: the frontend's same-origin proxy, which reaches the API server.
  api: 'https://aotm.justplaybo.it/api',
  issuer: 'https://auth.fantasymaps.org',
  // AOTM's application at the identity provider: AOTM's API accepts its id tokens.
  clientId: '336784454796257311',
};

export function registerSettings() {
  const world = (key, type, def) => game.settings.register(MODULE, key, {
    scope: 'world', config: true, type, default: def,
    name: `AOTMVAULT.Settings.${key}.Name`, hint: `AOTMVAULT.Settings.${key}.Hint`,
  });
  const client = (key, type, def) => game.settings.register(MODULE, key, { scope: 'client', config: false, type, default: def });
  world('api', String, DEFAULTS.api);
  world('issuer', String, DEFAULTS.issuer);
  world('clientId', String, DEFAULTS.clientId);
  client('token', String, '');
  client('refresh', String, '');
  // Test servers only (AOTM_AUTH_DISABLED): the user named in X-Dev-User, instead of a sign-in.
  client('devUser', String, '');
  // The vault's list: only the dossiers of this world's game.
  client('onlyThisGame', Boolean, false);
}

export const get = (key) => game.settings.get(MODULE, key);
export const set = (key, value) => game.settings.set(MODULE, key, value);
