// The module's words (languages/en.json, it.json), under AOTMVAULT.
export const L = (key, data) => (data ? game.i18n.format(`AOTMVAULT.${key}`, data) : game.i18n.localize(`AOTMVAULT.${key}`));

/** Escapes text for HTML. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
