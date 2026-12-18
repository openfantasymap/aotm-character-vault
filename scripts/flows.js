// What the vault does in a world: import a dossier as an actor (or into an actor), and send an
// actor back to its dossier. The dialogs ask first; every one has Cancel.
import { planImport, notesPlan, planExport, fingerprint, originOf, gameOf, rulesetOf } from './core/mapping.js';
import { client, tabulaLinkOf, tabulaActorsOf } from './auth-state.js';
import { importDialog, sendDialog, conflictDialog, nothingToSend, keptReport, explainError } from './dialogs.js';
import { MODULE, get } from './settings.js';
import { L } from './i18n.js';

const typesOf = (doc) => (game.documentTypes?.[doc] ?? globalThis[doc]?.TYPES ?? []).filter((t) => t !== 'base');

/** What the mapping needs to know about this world. */
export function worldCtx() {
  return {
    systemId: game.system.id,
    worldId: game.world.id,
    modules: new Set([...game.modules].map((m) => m.id ?? m[0])),
    actorTypes: typesOf('Actor'),
    itemTypes: typesOf('Item'),
  };
}

/** The link an actor keeps to its dossier (flags.aotm-character-vault), or null. */
export const linkOf = (actor) => {
  const f = actor?.flags?.[MODULE];
  return f?.dossier ? f : null;
};

/** The actors of this world linked to a dossier. */
export const actorsLinkedTo = (cid) => game.actors.filter((a) => linkOf(a)?.dossier === cid);

function newLink(sheet, cid, extra = {}) {
  return {
    dossier: cid,
    format: originOf(sheet),
    game: gameOf(sheet),
    api: String(get('api') || '').replace(/\/+$/, ''),
    fingerprint: fingerprint(sheet),
    syncedAt: new Date().toISOString(),
    ...extra,
  };
}

/** Where this system keeps a biography: the first text field among the usual places. */
export function biographyPath(type) {
  let blank = {};
  try { blank = new (Actor.implementation ?? Actor)({ name: 'x', type }).toObject().system || {}; } catch { /* none */ }
  const candidates = ['details.biography.value', 'details.biography.public', 'details.biography.backstory', 'biography', 'details.biography', 'description', 'details.description', 'notes', 'details.notes'];
  const p = candidates.find((c) => typeof foundry.utils.getProperty(blank, c) === 'string');
  return p ? `system.${p}` : null;
}

/** Values the system did not keep as they came (it derives them): [labels]. */
function notKept(actor, plan) {
  const src = actor.toObject();
  const out = [];
  for (const m of plan.mapped || []) {
    if (!m.path) continue;
    const v = foundry.utils.getProperty(src, m.path);
    const same = v === m.value || (v !== undefined && v !== null && String(v) === String(m.value));
    if (!same) out.push(m.label);
  }
  return out;
}

async function createActor(data, fallback) {
  const cls = Actor.implementation ?? Actor;
  try {
    return await cls.create(data);
  } catch (e) {
    if (!fallback) throw e;
    console.warn(`${MODULE} | the system refused the sheet's own values, importing the mapped ones only`, e);
    return cls.create(fallback);
  }
}

/**
 * Import dossier `cid` (asks first). `row`: the list's entry (last change), optional.
 * Resolves to the actor made or updated, or null.
 */
export async function importDossier(cid, { row = null, confirm = true } = {}) {
  let sheet;
  try {
    sheet = await client().character(cid);
  } catch (e) {
    ui.notifications.error(explainError(e));
    return null;
  }
  const ctx = worldCtx();
  const plan = planImport(sheet, ctx);
  const linked = actorsLinkedTo(cid);
  const tabula = tabulaActorsOf(cid);
  const choice = confirm ? await importDialog({ sheet, plan, linked, tabula, ctx }) : { act: plan.mode === 'notes' ? 'notes' : 'new' };
  if (!choice) return null;
  const extra = row?.last_used ? { remoteChanged: row.last_used } : {};

  if (choice.act === 'notes') {
    const type = notesPlan(sheet, ctx, null).actor.type;
    const bio = biographyPath(type);
    const { actor: data, html } = notesPlan(sheet, ctx, bio);
    data.flags = { [MODULE]: newLink(sheet, cid, { ...extra, notesOnly: true }) };
    const actor = await createActor(data);
    if (!bio && actor) {
      // No biography field in this system: the notes go in a journal entry next to it.
      await JournalEntry.create({ name: `AOTM: ${data.name}`, pages: [{ name: data.name, type: 'text', text: { content: html } }] });
    }
    ui.notifications.info(L('Import.NotesDone', { name: data.name }));
    return actor;
  }

  if (choice.act === 'update') {
    const actor = game.actors.get(choice.actorId);
    if (!actor) return null;
    await applyToActor(actor, plan, sheet, cid, extra);
    ui.notifications.info(L('Import.Updated', { name: actor.name }));
    return actor;
  }

  const data = structuredClone(plan.actor);
  data.flags = { ...(data.flags || {}), [MODULE]: newLink(sheet, cid, extra) };
  const fallback = plan.strict ? { ...structuredClone(plan.strict), flags: data.flags } : null;
  let actor;
  try {
    actor = await createActor(data, fallback);
  } catch (e) {
    console.error(e);
    ui.notifications.error(L('Import.Failed', { why: e.message }));
    return null;
  }
  for (const s of plan.statuses || []) await actor.toggleStatusEffect?.(s, { active: true }).catch(() => {});
  const lost = plan.mode === 'mapped' ? notKept(actor, plan) : [];
  await keptReport({ actor, plan, lost });
  return actor;
}

/** Replace an actor's values with the dossier's (a re-import, or AOTM's side of a conflict). */
export async function applyToActor(actor, plan, sheet, cid, extra = {}) {
  const link = { ...(linkOf(actor) || {}), ...newLink(sheet, cid, extra) };
  if (plan.mode === 'foundry') {
    const d = plan.actor;
    // The system is replaced whole (recursive: false); the flags are merged after, so other
    // modules' flags stay.
    await actor.update({ name: d.name, img: d.img, system: d.system }, { recursive: false, diff: false });
    await actor.update({ [`flags.${MODULE}`]: link });
    const old = actor.items.map((i) => i.id);
    if (old.length) await actor.deleteEmbeddedDocuments('Item', old);
    if (d.items?.length) await actor.createEmbeddedDocuments('Item', d.items, { keepId: true });
    const oldFx = actor.effects.map((e) => e.id);
    if (oldFx.length) await actor.deleteEmbeddedDocuments('ActiveEffect', oldFx);
    if (d.effects?.length) await actor.createEmbeddedDocuments('ActiveEffect', d.effects, { keepId: true });
    return actor;
  }
  if (plan.mode === 'mapped') {
    const values = plan.strict || plan.actor;
    const update = foundry.utils.flattenObject({ name: values.name, system: values.system || {} });
    update[`flags.${MODULE}`] = link;
    await actor.update(update);
    const have = new Set(actor.items.map((i) => `${i.type}:${i.name}`));
    const add = (values.items || []).filter((i) => !have.has(`${i.type}:${i.name}`));
    if (add.length) await actor.createEmbeddedDocuments('Item', add);
    for (const s of plan.statuses || []) await actor.toggleStatusEffect?.(s, { active: true }).catch(() => {});
    return actor;
  }
  await actor.update({ [`flags.${MODULE}`]: link });
  return actor;
}

/** Send an actor back to its dossier (asks first; warns when AOTM changed it meanwhile). */
export async function sendBack(actor) {
  const link = linkOf(actor);
  if (!link) return ui.notifications.warn(L('Send.NotLinked'));
  if (link.notesOnly) return ui.notifications.warn(L('Send.NotesOnly'));
  let current;
  try {
    current = await client().character(link.dossier);
  } catch (e) {
    return ui.notifications.error(explainError(e));
  }
  if (fingerprint(current) !== link.fingerprint) {
    let changed = null;
    try { changed = (await client().characters()).find((c) => c.id === link.dossier)?.last_used || null; } catch { /* not listed */ }
    const c = await conflictDialog({ actor, link, changed });
    if (!c) return null;
    if (c === 'theirs') {
      const plan = planImport(current, worldCtx());
      await applyToActor(actor, plan, current, link.dossier, changed ? { remoteChanged: changed } : {});
      ui.notifications.info(L('Conflict.Took', { name: actor.name }));
      return actor;
    }
  }
  const plan = planExport(current, actor.toObject(), { systemId: game.system.id, statuses: actor.statuses || new Set() });
  if (plan.refused) return ui.notifications.error(L('Send.NoMapping', { game: gameOf(current), system: game.system.title }));
  const tabula = tabulaLinkOf(actor.id);
  const empty = !plan.changes.length && !plan.otherFields && !plan.items?.added?.length && !plan.items?.removed?.length;
  if (empty) return nothingToSend({ actor, plan });
  const ok = await sendDialog({ actor, plan, link, tabula });
  if (!ok) return null;
  try {
    const saved = await client().putCharacter(link.dossier, plan.data);
    await actor.update({ [`flags.${MODULE}`]: { ...link, fingerprint: fingerprint(saved), syncedAt: new Date().toISOString(), format: originOf(saved) } });
    ui.notifications.info(L('Send.Done', { name: actor.name }));
    return saved;
  } catch (e) {
    ui.notifications.error(explainError(e));
    return null;
  }
}

/** Whether this world's system has a mapping (for the vault's notes). */
export const hasMapping = () => !!rulesetOf(game.system.id);
