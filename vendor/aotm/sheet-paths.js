// Vendored from openfantasymap/charsheet src/app/sheet-paths.ts at aa8a288 (tools/vendor.mjs: types erased). GPL-3.0-or-later.
/**
 * One sheet template for every origin of a character. Sheet templates bind their widgets to
 * Foundry-style paths (`system.stress.value`, `items.class.name`); a character imported from
 * Roll20 keeps the same things as attributes (`@stress`, `@playbook`) and repeating sections
 * (`repeating_item_<row>_name`). This layer maps a template's path to where the sheet in hand
 * keeps it, from the system's slot table in rules.json (`slots[].at.foundry` → `at.roll20`,
 * `maxAt` likewise) plus the extra `aliases` rules.json lists for what the slots don't name
 * (playbook, heritage, look, item lists...). Pure logic: no Angular.
 *
 * Alias values: a path (`@playbook`, `system.details.look`), a constant (`=8`, read-only: a
 * maximum Roll20 doesn't store), or a repeating section as a list
 * (`{"repeating": "inventory", "fields": {"name": "itemname", "system.quantity": "itemcount"}}`,
 * read-only).
 */
import { getPath, setPath } from './field-path.js';
/** The sheet's origin: Roll20 exports have `attribs`, Foundry ones `_stats.systemId`. */
export function originOf(sheet) {
    if (sheet && Array.isArray(sheet.attribs))
        return 'roll20';
    if (sheet && sheet._stats && typeof sheet._stats.systemId === 'string')
        return 'foundry';
    return 'aotm';
}
/** The path table of a system's rules.json: Foundry path → path in each other origin. */
export function pathTable(rules) {
    const out = {};
    const put = (origin, from, to, kind) => {
        if (typeof from !== 'string' || !from || to === undefined || to === null || to === '')
            return;
        if (typeof to !== 'string' && !(typeof to === 'object' && typeof to.repeating === 'string'))
            return;
        if (to === from)
            return;
        (out[origin] ||= {})[from] = { to: to, ...(kind ? { kind } : {}) };
    };
    for (const s of Array.isArray(rules?.slots) ? rules.slots : []) {
        const at = s?.at || {};
        for (const origin of ['roll20', 'aotm']) {
            put(origin, at.foundry, at[origin], s.kind);
            put(origin, s?.maxAt?.foundry, s?.maxAt?.[origin]);
        }
    }
    // Aliases win over slots: they are written by hand for the sheets.
    for (const [origin, table] of Object.entries(rules?.aliases || {})) {
        if (!table || typeof table !== 'object')
            continue;
        for (const [from, to] of Object.entries(table)) {
            // A plain path, a repeating section, or {path, kind} (e.g. a flag the slots don't name).
            const withKind = typeof to === 'object' && to !== null && typeof to.path === 'string';
            put(origin, from, withKind ? to.path : to, withKind ? to.kind : undefined);
        }
    }
    return out;
}
/** Where `path` lives in `sheet`: the entry for its origin, or the path itself. */
export function entryFor(table, sheet, path) {
    if (!table || path.startsWith('@'))
        return { to: path };
    const origin = originOf(sheet);
    if (origin === 'foundry')
        return { to: path };
    return table[origin]?.[path] || { to: path };
}
const OFF = new Set(['', '0', 'off', 'false', 'no']);
/** A Roll20 repeating section as rows: `repeating_<section>_<row>_<field>` attributes. */
export function repeatingRows(sheet, r) {
    const prefix = `repeating_${r.repeating}_`;
    const rows = new Map();
    const attribs = (Array.isArray(sheet?.attribs) ? sheet.attribs : []).filter((a) => typeof a?.name === 'string' && a.name.startsWith(prefix));
    // Row ids are Roll20's `-Abc123...` and may contain `_`: the ids come from the attributes
    // ending in a known field; the other attributes of a row are the rest after its id.
    const known = Object.values(r.fields || {});
    for (const a of attribs) {
        const rest = a.name.slice(prefix.length);
        const f = known.find((k) => rest.endsWith(`_${k}`));
        if (f)
            rows.set(rest.slice(0, -f.length - 1), { _row: rest.slice(0, -f.length - 1) });
    }
    for (const a of attribs) {
        const rest = a.name.slice(prefix.length);
        let id = [...rows.keys()].find((k) => rest.startsWith(`${k}_`));
        if (id === undefined) {
            const i = rest.lastIndexOf('_');
            if (i <= 0)
                continue;
            id = rest.slice(0, i);
            if (!rows.has(id))
                rows.set(id, { _row: id });
        }
        rows.get(id)[rest.slice(id.length + 1)] = a.current;
    }
    return [...rows.values()].map((row) => {
        const out = { ...row };
        for (const [target, f] of Object.entries(r.fields || {}))
            if (row[f] !== undefined)
                setPath(out, target, row[f]);
        return out;
    }).filter((row) => Object.keys(row).some((k) => k !== '_row' && row[k] !== '' && row[k] !== undefined));
}
/** Reads a template path from a sheet of any origin. */
export function readField(table, sheet, path, asList = true) {
    const e = entryFor(table, sheet, path);
    if (typeof e.to !== 'string')
        return repeatingRows(sheet, e.to);
    if (e.to.startsWith('=')) {
        const c = e.to.slice(1);
        return /^-?\d+(\.\d+)?$/.test(c) ? Number(c) : c;
    }
    const v = getPath(sheet, e.to, asList);
    if (e.kind === 'flag' && e.to.startsWith('@'))
        return v === undefined ? undefined : !OFF.has(String(v).trim().toLowerCase());
    return v;
}
/**
 * The origin path a template path writes, and the value to write there (a Roll20 flag as
 * 'on' / '0', as the live table writes it), or null when it can't be written (a constant or a
 * repeating section).
 */
export function writeTarget(table, sheet, path, value) {
    const e = entryFor(table, sheet, path);
    if (typeof e.to !== 'string' || e.to.startsWith('='))
        return null;
    if (e.kind === 'flag' && e.to.startsWith('@') && typeof value === 'boolean')
        return { path: e.to, value: value ? 'on' : '0' };
    return { path: e.to, value };
}
