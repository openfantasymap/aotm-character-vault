// Moving a character between an AOTM dossier and a Foundry actor. Pure logic: no Foundry globals
// here (what the world offers comes in a `ctx`), so the tests run it in Node.
//
// A dossier's `data` is the raw sheet AOTM keeps: a Foundry export (`_stats.systemId`), a Roll20
// export (`attribs`) or AOTM's own sheet (anything else). Formats are told apart as AOTM's
// charsheet does (vendor/aotm/sheet-paths.js `originOf`).
//
// * A Foundry sheet of this world's system is the actor's own data: it is imported as it is
//   (ids, links to other worlds and missing images taken out) and sent back whole.
// * A Roll20 or AOTM sheet goes through AOTM's slot table for the system (vendor/slots: the slots'
//   Foundry, Roll20 and AOTM paths, and the `aliases` the sheets use for what slots don't name).
//   Each Foundry path the table names is read where the dossier keeps it and written to the
//   actor; sending back writes only those values, where the dossier keeps them, in its own format.
// * Anything else (a system without a table, a dossier of another game) can become a "notes
//   only" actor: the name, the picture and the raw values in its biography.
import { TABLES, SYSTEMS } from '../../vendor/slots/index.js';
import { MODELS } from '../../vendor/models/index.js';
import { SlotBook } from '../../vendor/aotm/slots.js';
import { pathTable, readField, writeTarget, originOf } from '../../vendor/aotm/sheet-paths.js';
import { getPath, setPath } from '../../vendor/aotm/field-path.js';

export { originOf };

/** AOTM's game slug of a Foundry system (AOTM's API: FOUNDRY_SYSTEM_ALIASES, else lower case). */
const FOUNDRY_ALIASES = { 'blades-in-the-dark': 'bitd', sta: 'sta1e', CoC7: 'coc7', pf1: 'pf1e', pf2e: 'pf2e', 'scum-and-villainy': 'snv', mosh: 'mothership1e' };
export const gameOfSystem = (systemId) => SYSTEMS[systemId] || FOUNDRY_ALIASES[systemId] || String(systemId || '').toLowerCase();

/** The ruleset (slot table) that maps a Foundry system, or null. */
export const rulesetOf = (systemId) => SYSTEMS[systemId] || null;

/** The game a dossier is for: its `game`, or its Foundry system's. */
export function gameOf(sheet) {
  if (sheet?.game) return String(sheet.game);
  const sys = sheet?._stats?.systemId;
  return sys ? gameOfSystem(sys) : '';
}

/** The Foundry systems with a mapping (for the README and the notes). */
export const MAPPED_SYSTEMS = Object.keys(SYSTEMS);

const books = new Map();
/** The slot book of a ruleset (its slot table and the model it plays with). */
export function bookOf(ruleset) {
  if (!TABLES[ruleset]) return null;
  if (!books.has(ruleset)) {
    const table = TABLES[ruleset];
    const base = table.tabula?.model ? MODELS[table.tabula.model] || null : null;
    books.set(ruleset, new SlotBook(table, base));
  }
  return books.get(ruleset);
}

const tables = new Map();
const tableOf = (ruleset) => {
  if (!tables.has(ruleset)) tables.set(ruleset, pathTable(TABLES[ruleset]));
  return tables.get(ruleset);
};

const humanize = (path) => path.replace(/^system\./, '').replace(/\.value$/, '').split('.').map((s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ')).join(' › ');
const NUMERIC = new Set(['counter', 'track', 'rollable']);

/**
 * The Foundry paths a ruleset's table names: [{ path, label, kind, slot }]. Slots first (their
 * value and their maximum), then the aliases (descriptive fields: playbook, look, deity…).
 * `item` fields (`items.<type>.<field>`) and repeating sections are told apart.
 */
export function fieldsOf(ruleset) {
  const table = TABLES[ruleset];
  if (!table) return [];
  const out = new Map();
  const add = (f) => { if (!out.has(f.path)) out.set(f.path, f); };
  for (const s of table.slots || []) {
    const p = s.at?.foundry;
    if (typeof p === 'string' && p) add({ path: p, label: s.label || humanize(p), kind: s.kind, type: s.type, slot: s.id });
    const m = s.maxAt?.foundry;
    if (typeof m === 'string' && m) add({ path: m, label: `${s.label || humanize(p || m)} (max)`, kind: 'counter', slot: s.id, max: true });
  }
  for (const aliases of Object.values(table.aliases || {})) {
    for (const [p, to] of Object.entries(aliases || {})) {
      const repeating = to && typeof to === 'object' && typeof to.repeating === 'string';
      add({ path: p, label: humanize(p), kind: repeating ? 'repeating' : 'alias' });
    }
  }
  return [...out.values()];
}

// ------------------------------------------------------------------------------- values

const isNum = (v) => v !== '' && v !== null && v !== undefined && typeof v !== 'boolean' && Number.isFinite(Number(v));
const OFF = new Set(['', '0', 'off', 'false', 'no']);

/** A raw value as the Foundry field wants it (Roll20 keeps everything as text). */
export function coerce(field, v) {
  if (v === undefined || v === null) return undefined;
  if (field.kind === 'flag') return typeof v === 'boolean' ? v : !OFF.has(String(v).trim().toLowerCase());
  if (NUMERIC.has(field.kind) || (field.kind === 'value' && field.type !== 'text')) {
    if (typeof v === 'object') v = v.value;
    return isNum(v) ? Number(v) : undefined;
  }
  if (typeof v === 'object') return undefined;
  if (typeof v === 'string' && v.trim() === '') return undefined;
  // Descriptive aliases: numbers stay numbers (a level), the rest text.
  return isNum(v) && typeof v === 'number' ? v : String(v);
}

/** Two values the same for a sheet (3 and "3", true and "on"). */
export function sameValue(a, b) {
  if (a === b) return true;
  if ((a === undefined || a === null || a === '') && (b === undefined || b === null || b === '')) return true;
  if (typeof a === 'boolean' || typeof b === 'boolean') {
    const t = (x) => (typeof x === 'boolean' ? x : !OFF.has(String(x ?? '').trim().toLowerCase()));
    return t(a) === t(b);
  }
  if (isNum(a) && isNum(b)) return Number(a) === Number(b);
  return JSON.stringify(a) === JSON.stringify(b);
}

/** A change from nothing to a default (an empty field that Foundry fills with 0): not worth listing. */
const trivial = (from, to) => (from === undefined || from === null || from === '') && (to === 0 || to === '0' || to === false || to === '' || to === null);

/** Whether a slot's conditions are Foundry status effects in this system (D&D 5e). */
export const STATUS_SYSTEMS = new Set(['dnd5e']);
const conditionKey = (field) => (field.slot && field.slot.startsWith('conditions.') ? field.slot.slice('conditions.'.length) : null);

// ------------------------------------------------------------------------------- images

export const DEFAULT_IMG = { actor: 'icons/svg/mystery-man.svg', item: 'icons/svg/item-bag.svg', effect: 'icons/svg/aura.svg' };

/**
 * An image path that works in this world, or the default: web and data URLs stay; files of
 * another world, of a module or system that is not here, are replaced.
 * ctx: { worldId, systemId, modules: Set of installed module ids }
 */
export function fixImg(src, ctx, kind = 'actor') {
  const def = DEFAULT_IMG[kind] || DEFAULT_IMG.actor;
  if (!src || typeof src !== 'string') return def;
  if (/^(https?:|data:)/i.test(src)) return src;
  const p = src.replace(/^\/+/, '');
  let m = p.match(/^worlds\/([^/]+)\//);
  if (m) return m[1] === ctx.worldId ? p : def;
  m = p.match(/^modules\/([^/]+)\//);
  if (m) return ctx.modules?.has(m[1]) ? p : def;
  m = p.match(/^systems\/([^/]+)\//);
  if (m) return m[1] === ctx.systemId ? p : def;
  return p;
}

const ID_RE = /^[A-Za-z0-9]{16}$/;
const VAULT = 'aotm-character-vault';

/** An embedded document (item, effect) ready for this world: no foreign ids or links. */
function cleanEmbedded(doc, ctx, kind) {
  const d = structuredClone(doc);
  if (!ID_RE.test(d._id || '')) delete d._id;
  for (const k of ['folder', 'sort', 'ownership', '_stats']) delete d[k];
  if ('img' in d || kind === 'item') d.img = fixImg(d.img, ctx, kind);
  if (Array.isArray(d.effects)) d.effects = d.effects.map((e) => cleanEmbedded(e, ctx, 'effect'));
  return d;
}

// ------------------------------------------------------------------------------- importing

/**
 * What importing a dossier into this world gives.
 * ctx: { systemId, worldId, modules: Set, actorTypes: [...], itemTypes: [...] }
 * Returns { mode: 'foundry' | 'mapped' | 'notes', format, game, ruleset, reason,
 *           actor (creation data), statuses ([ids]), mapped ([{label, value}]), skipped ([labels]),
 *           others (count of source values the table does not name) }
 * `mode: 'notes'` is only an offer: the caller asks first (notesPlan makes its data).
 */
export function planImport(sheet, ctx) {
  const format = originOf(sheet);
  const game = gameOf(sheet);
  const worldGame = gameOfSystem(ctx.systemId);
  const ruleset = rulesetOf(ctx.systemId);
  const base = { format, game, ruleset, statuses: [], mapped: [], skipped: [], others: 0 };

  if (format === 'foundry' && sheet._stats.systemId === ctx.systemId) {
    return { ...base, mode: 'foundry', actor: foundryActorData(sheet, ctx) };
  }
  if (game && game !== worldGame) return { ...base, mode: 'notes', reason: 'other-game' };
  if (format === 'foundry') return { ...base, mode: 'notes', reason: 'other-system' };
  if (!ruleset) return { ...base, mode: 'notes', reason: 'no-mapping' };
  return { ...base, mode: 'mapped', ...mappedActorData(sheet, ruleset, ctx) };
}

/** A Foundry export of this system, as creation data: what makes it belong elsewhere taken out. */
export function foundryActorData(sheet, ctx) {
  const d = structuredClone(sheet);
  // AOTM's own fields, and the document's place in another world.
  for (const k of ['aotm', 'game', 'character_type', '_id', 'folder', 'sort', 'ownership', '_stats']) delete d[k];
  if (d.flags) {
    delete d.flags[VAULT];
    delete d.flags['tabula-foundry'];
  }
  if (!ctx.actorTypes?.includes(d.type)) d.type = defaultActorType(ctx.actorTypes);
  d.img = fixImg(d.img, ctx, 'actor');
  if (d.prototypeToken?.texture) d.prototypeToken.texture.src = fixImg(d.prototypeToken.texture.src || d.img, ctx, 'actor');
  d.items = (Array.isArray(d.items) ? d.items : []).filter((i) => !ctx.itemTypes || ctx.itemTypes.includes(i.type)).map((i) => cleanEmbedded(i, ctx, 'item'));
  d.effects = (Array.isArray(d.effects) ? d.effects : []).map((e) => cleanEmbedded(e, ctx, 'effect'));
  return d;
}

/** The actor type a sheet without one becomes: `character` where the system has it. */
export function defaultActorType(types = []) {
  const usable = types.filter((t) => t !== 'base');
  return usable.includes('character') ? 'character' : usable.includes('pc') ? 'pc' : usable[0] || 'character';
}

/** A Roll20 or AOTM sheet through the slot table: the actor's creation data and what went in. */
export function mappedActorData(sheet, ruleset, ctx) {
  const format = originOf(sheet);
  const table = tableOf(ruleset);
  const book = bookOf(ruleset);
  const statusesOn = STATUS_SYSTEMS.has(ctx.systemId);
  const actor = { name: String(sheet.name || readField(table, sheet, '@character_name') || 'Unnamed'), type: defaultActorType(ctx.actorTypes), img: fixImg(sheet.img, ctx, 'actor'), system: {}, items: [] };
  const mapped = [];
  const skipped = [];
  const statuses = [];
  const used = new Set(['name', 'sheet_type', 'character_name']);
  const itemsByType = new Map();
  const itemOf = (type) => { if (!itemsByType.has(type)) itemsByType.set(type, { type, system: {} }); return itemsByType.get(type); };
  const modelled = !!TABLES[ruleset].tabula?.model;
  // An AOTM sheet keeps Foundry's own paths: its whole `system` is the base (skill ranks,
  // boosts… that the table does not name), and the table's values go over it. The caller falls
  // back to `strict` (the table's values only) if the system refuses the base.
  const strict = structuredClone(actor);
  if (format === 'aotm' && sheet.system && typeof sheet.system === 'object') actor.system = dropNulls(structuredClone(sheet.system));

  for (const f of fieldsOf(ruleset)) {
    const entry = format === 'roll20' ? table.roll20?.[f.path] : table.aotm?.[f.path];
    if (entry && typeof entry.to === 'string' && entry.to.startsWith('@')) used.add(entry.to.slice(1).split('.')[0]);
    if (f.kind === 'repeating') {
      // A Roll20 repeating section (attacks, inventory): one item per row, by name.
      const m = f.path.match(/^items\.([^.]+)$/);
      const rows = readField(table, sheet, f.path);
      if (!m || !Array.isArray(rows)) continue;
      for (const row of rows) {
        if (!row?.name) continue;
        const it = { name: String(row.name), type: m[1], system: {} };
        const qty = getPath(row, 'system.quantity');
        if (isNum(qty)) it.system.quantity = Number(qty);
        actor.items.push(it);
        mapped.push({ label: f.label, value: it.name });
      }
      continue;
    }
    let raw = readField(table, sheet, f.path);
    if (raw === undefined && f.slot && !f.max && modelled && f.kind !== 'rollable') {
      // The slot may live where the model's format says (a projection), not at a plain path.
      // Not for systems whose values AOTM derives (PF, CoC): Foundry derives them too.
      const slot = book?.slot(f.slot);
      if (slot && slot.kind !== 'list') raw = book.read(sheet, slot);
    }
    const v = coerce(f, raw);
    if (v === undefined) continue;
    const item = f.path.match(/^items\.([^.]+)\.(.+)$/);
    if (item) {
      setPath(itemOf(item[1]), item[2], v);
      mapped.push({ label: f.label, value: v });
      continue;
    }
    if (f.kind === 'flag' && statusesOn && conditionKey(f)) {
      if (v) statuses.push(conditionKey(f));
      if (v) mapped.push({ label: f.label, value: true });
      continue;
    }
    if (f.kind === 'flag' && !v) continue;
    if (setPath(actor, f.path, v)) { setPath(strict, f.path, v); mapped.push({ label: f.label, value: v, path: f.path }); } else skipped.push(f.label);
  }
  for (const it of itemsByType.values()) if (it.name) actor.items.push({ ...it, name: String(it.name) });

  // The inventory: AOTM sheets keep Foundry-style items; Roll20 ones a list the slot reads.
  if (format === 'aotm' && Array.isArray(sheet.items) && sheet.items.length) {
    for (const i of sheet.items) {
      if (!i?.name || !i.type) continue;
      if (actor.items.some((x) => x.type === i.type && x.name === i.name)) continue;
      actor.items.push(cleanEmbedded(i, ctx, 'item'));
    }
  } else {
    const inv = book?.inventory;
    const list = inv ? book.read(sheet, inv) : null;
    const type = inv?.at?.foundry?.type || 'item';
    for (const it of Array.isArray(list) ? list : []) {
      if (!it?.name || actor.items.some((x) => x.name === it.name)) continue;
      actor.items.push({ name: String(it.name), type, system: isNum(it.qty) && Number(it.qty) !== 1 ? { quantity: Number(it.qty) } : {} });
      mapped.push({ label: inv.label || 'Items', value: it.name });
    }
  }
  const dropped = actor.items.filter((i) => ctx.itemTypes && !ctx.itemTypes.includes(i.type));
  actor.items = actor.items.filter((i) => !dropped.includes(i)).map((i) => ({ ...i, img: fixImg(i.img, ctx, 'item') }));
  for (const i of dropped) skipped.push(`${i.name} (${i.type})`);

  strict.items = actor.items;
  let others = 0;
  if (format === 'roll20') others = (sheet.attribs || []).filter((a) => a?.name && !used.has(a.name) && !/^repeating_/.test(a.name) && String(a.current ?? '') !== '').length;
  return { actor, strict: format === 'aotm' ? strict : null, statuses, mapped, skipped, others };
}

/** An object without its null and undefined leaves (a sheet's `abilities: null`). */
function dropNulls(v) {
  if (Array.isArray(v)) return v.map(dropNulls);
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, dropNulls(x)]));
  return v;
}

/**
 * A "notes only" actor: the name, the picture, and the raw values as HTML for its biography.
 * `bioPath` is where this system keeps a biography (the caller finds it), or null.
 */
export function notesPlan(sheet, ctx, bioPath) {
  const actor = { name: String(sheet.name || 'Unnamed'), type: defaultActorType(ctx.actorTypes), img: fixImg(sheet.img, ctx, 'actor') };
  const html = notesHtml(sheet);
  if (bioPath) setPath(actor, bioPath, html);
  return { actor, html };
}

const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The raw values of a sheet as an HTML table (at most `limit` rows). */
export function notesHtml(sheet, limit = 400) {
  const rows = [];
  if (originOf(sheet) === 'roll20') {
    for (const a of sheet.attribs || []) {
      if (!a?.name || (String(a.current ?? '') === '' && String(a.max ?? '') === '')) continue;
      rows.push([a.name, a.max !== undefined && a.max !== '' ? `${a.current} / ${a.max}` : a.current]);
    }
  } else {
    const walk = (v, p) => {
      if (rows.length > limit) return;
      if (v === null || v === undefined || v === '') return;
      if (Array.isArray(v)) {
        v.forEach((x, i) => walk(x, `${p}[${x?.name ? x.name : i}]`));
      } else if (typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) if (!['_id', '_stats', 'flags', 'ownership', 'img'].includes(k)) walk(x, p ? `${p}.${k}` : k);
      } else rows.push([p, v]);
    };
    walk(sheet, '');
  }
  const body = rows.slice(0, limit).map(([k, v]) => `<tr><td>${escape(k)}</td><td>${escape(v)}</td></tr>`).join('');
  const more = rows.length > limit ? `<p>… ${rows.length - limit} more</p>` : '';
  return `<h2>AOTM</h2><p>${escape(gameOf(sheet) || '?')} · ${escape(originOf(sheet))}</p><table>${body}</table>${more}`;
}

// ------------------------------------------------------------------------------- sending back

/**
 * The dossier that sending an actor back makes, and what changes.
 * `actor`: actor.toObject() (source data); ctx: { systemId, statuses: Set (active status ids) }.
 * Returns { format, data, changes: [{label, from, to}], unmapped: [labels], items: {added, removed} }
 */
export function planExport(dossier, actor, ctx) {
  const format = originOf(dossier);
  if (format === 'foundry') return exportFoundry(dossier, actor, ctx);
  const ruleset = rulesetOf(ctx.systemId);
  if (!ruleset || (gameOf(dossier) && gameOf(dossier) !== gameOfSystem(ctx.systemId))) {
    return { format, data: null, changes: [], unmapped: [], refused: 'no-mapping' };
  }
  return exportMapped(dossier, actor, ruleset, ctx);
}

/** Names of a sheet's items, with how many of each. */
const itemCounts = (sheet) => {
  const m = new Map();
  for (const i of Array.isArray(sheet?.items) ? sheet.items : []) if (i?.name) m.set(`${i.type}:${i.name}`, (m.get(`${i.type}:${i.name}`) || 0) + 1);
  return m;
};
function itemChanges(before, after) {
  const a = itemCounts(before);
  const b = itemCounts(after);
  const added = [];
  const removed = [];
  for (const [k, n] of b) for (let i = a.get(k) || 0; i < n; i++) added.push(k.split(':').slice(1).join(':'));
  for (const [k, n] of a) for (let i = b.get(k) || 0; i < n; i++) removed.push(k.split(':').slice(1).join(':'));
  return { added, removed };
}

/** Leaves of two objects that differ (dotted paths), at most `limit`. */
export function leafDiff(a, b, prefix = '', out = [], limit = 2000) {
  if (out.length >= limit) return out;
  const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (obj(a) && obj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) leafDiff(a[k], b[k], prefix ? `${prefix}.${k}` : k, out, limit);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(prefix);
  return out;
}

function exportFoundry(dossier, actor, ctx) {
  const data = structuredClone(actor);
  delete data._id;
  for (const k of ['folder', 'sort', 'ownership']) delete data[k];
  if (data.flags) delete data.flags[VAULT];
  // AOTM keeps its own fields: the dossier's id and game.
  if (dossier.aotm) data.aotm = dossier.aotm;
  if (dossier.game) data.game = dossier.game;
  const changes = [];
  if (dossier.name !== data.name) changes.push({ label: 'Name', from: dossier.name, to: data.name });
  const ruleset = rulesetOf(ctx.systemId);
  const named = new Set();
  for (const f of ruleset ? fieldsOf(ruleset) : []) {
    if (f.path.startsWith('items.') || f.kind === 'repeating') continue;
    named.add(f.path);
    const from = getPath(dossier, f.path);
    const to = getPath(data, f.path);
    if (to === undefined && from === undefined) continue;
    if (!sameValue(from, to) && !trivial(from, to) && typeof to !== 'object' && typeof from !== 'object') changes.push({ label: f.label, from, to });
  }
  const other = leafDiff(dossier.system || {}, data.system || {}, 'system').filter((p) => !named.has(p));
  return { format: 'foundry', data, changes, unmapped: [], items: itemChanges(dossier, data), otherFields: other.length };
}

function exportMapped(dossier, actor, ruleset, ctx) {
  const format = originOf(dossier);
  const table = tableOf(ruleset);
  const data = structuredClone(dossier);
  const changes = [];
  const unmapped = [];
  const statusesOn = STATUS_SYSTEMS.has(ctx.systemId);
  if (actor.name && actor.name !== dossier.name) {
    changes.push({ label: 'Name', from: dossier.name, to: actor.name });
    data.name = actor.name;
  }
  for (const f of fieldsOf(ruleset)) {
    if (f.kind === 'repeating' || f.path.startsWith('items.')) continue;
    const from = readField(table, dossier, f.path);
    let to;
    if (f.kind === 'flag' && statusesOn && conditionKey(f)) to = !!ctx.statuses?.has(conditionKey(f));
    else to = getPath(actor, f.path);
    if (to === undefined || (to !== null && typeof to === 'object')) {
      // Foundry derives it (a skill's total, a save): the dossier keeps its own number.
      if (from !== undefined && from !== '' && from !== null && f.kind !== 'flag') unmapped.push({ label: f.label, why: 'derived' });
      continue;
    }
    if (sameValue(from, to) || trivial(from, to)) continue;
    const t = writeTarget(table, data, f.path, to);
    // A Roll20 sheet keeps values in attributes only: a slot without one has no place there.
    if (!t || (format === 'roll20' && !t.path.startsWith('@'))) { unmapped.push({ label: f.label, why: 'format' }); continue; }
    // Roll20 keeps text; a sheet that had text keeps text.
    const value = t.path.startsWith('@') ? t.value : typeof from === 'string' && typeof to === 'number' ? String(to) : t.value;
    if (setPath(data, t.path, value)) changes.push({ label: f.label, from, to });
    else unmapped.push({ label: f.label, why: 'format' });
  }
  const items = itemChanges(format === 'aotm' ? dossier : { items: [] }, format === 'aotm' ? actor : { items: [] });
  return { format, data, changes, unmapped, items, itemsKept: true };
}

// ------------------------------------------------------------------------------- conflicts

/** A JSON value with its keys sorted (Postgres' jsonb does not keep their order). */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v !== null && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/** A short fingerprint of a dossier (cyrb53: no WebCrypto needed, works over plain http). */
export function fingerprint(v) {
  const str = canonical(v);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
