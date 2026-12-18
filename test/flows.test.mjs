// The vault in a (fake) Foundry world: who signs in, importing, sending back, conflicts, Tabula.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { install, addActor } from './fake-foundry.mjs';

const j = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const { registerSettings, MODULE } = await import('../scripts/settings.js');
const flows = await import('../scripts/flows.js');
const { who, tabulaToken } = await import('../scripts/auth-state.js');
const { fingerprint } = await import('../scripts/core/mapping.js');

const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const valid = (user) => jwt({ preferred_username: user, exp: Math.floor(Date.now() / 1000) + 3600 });

/** A fake AOTM: dossiers by id; records PUTs. */
function aotm(dossiers) {
  const puts = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const m = u.pathname.match(/\/api\/characters(?:\/(.+))?$/);
    const ok = (b) => ({ ok: true, status: 200, json: async () => structuredClone(b) });
    if (u.pathname.endsWith('/parties')) return ok([]);
    if (m && !m[1]) return ok(Object.entries(dossiers).map(([id, d]) => ({ id, name: d.name, game: d.game, last_used: '2026-12-18T10:00:00Z' })));
    if (m && init.method === 'PUT') { const d = JSON.parse(init.body); dossiers[decodeURIComponent(m[1])] = d; puts.push(d); return ok(d); }
    if (m) return dossiers[decodeURIComponent(m[1])] ? ok(dossiers[decodeURIComponent(m[1])]) : { ok: false, status: 404, json: async () => ({}) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return puts;
}

let F;
function world(system, itemTypes = ['item', 'class', 'heritage', 'background', 'vice', 'ability'], modules = [{ id: MODULE }]) {
  F = install({ system, itemTypes, modules });
  globalThis.game.system.title = system;
  registerSettings();
  globalThis.game.settings.set(MODULE, 'devUser', 'gm');
}

beforeEach(() => world('blades-in-the-dark'));

test('who: a dev user, else Tabula\'s sign-in for the same application, else the vault\'s own', async () => {
  assert.equal((await who()).via, 'dev');
  await game.settings.set(MODULE, 'devUser', '');
  assert.equal(await who(), null);
  world('blades-in-the-dark', undefined, [{ id: MODULE }, { id: 'tabula-foundry' }]);
  await game.settings.set(MODULE, 'devUser', '');
  game.settings.register('tabula-foundry', 'clientId', { default: '336784454796257311' });
  game.settings.register('tabula-foundry', 'token', { default: valid('mira') });
  assert.ok(tabulaToken());
  assert.deepEqual({ ...(await who()), token: '…' }, { token: '…', user: 'mira', via: 'tabula' });
  await game.settings.set('tabula-foundry', 'clientId', 'another-app');
  assert.equal(await who(), null, 'another application: not shared');
  await game.settings.set(MODULE, 'token', valid('ana'));
  assert.equal((await who()).user, 'ana');
});

test('import a Roll20 Blades dossier: an actor with the link flags', async () => {
  aotm({ 'c-1': j('roll20-blades.json') });
  F.answers.push('new');
  const actor = await flows.importDossier('c-1', { row: { last_used: '2026-12-18T10:00:00Z' } });
  assert.ok(actor);
  assert.equal(actor.system.stress.value, 2);
  const link = actor.flags[MODULE];
  assert.equal(link.dossier, 'c-1');
  assert.equal(link.format, 'roll20');
  assert.equal(link.remoteChanged, '2026-12-18T10:00:00Z');
  assert.ok(link.syncedAt);
  assert.equal(link.fingerprint, fingerprint(j('roll20-blades.json')));
  // The confirmation listed what maps.
  assert.match(F.asked[0].content, /Stress/);
  assert.ok(F.asked[0].buttons.some((b) => b.action === 'cancel'));
});

test('Cancel imports nothing', async () => {
  aotm({ 'c-1': j('roll20-blades.json') });
  F.answers.push('cancel');
  assert.equal(await flows.importDossier('c-1'), null);
  assert.equal(game.actors.length, 0);
});

test('send back: confirm, PUT in the dossier\'s format, new fingerprint', async () => {
  const dossiers = { 'c-1': j('roll20-blades.json') };
  const puts = aotm(dossiers);
  F.answers.push('new');
  const actor = await flows.importDossier('c-1');
  await actor.update({ 'system.stress.value': 6 });
  F.answers.push((o) => { assert.match(o.content, /Stress/); assert.ok(o.buttons.some((b) => b.action === 'cancel')); return 'send'; });
  await flows.sendBack(actor);
  assert.equal(puts.length, 1);
  assert.equal(puts[0].attribs.find((a) => a.name === 'stress').current, '6');
  assert.equal(actor.flags[MODULE].fingerprint, fingerprint(dossiers['c-1']));
});

test('send back, Cancel: nothing sent', async () => {
  const puts = aotm({ 'c-1': j('roll20-blades.json') });
  F.answers.push('new');
  const actor = await flows.importDossier('c-1');
  await actor.update({ 'system.coins': 0 });
  F.answers.push('cancel');
  await flows.sendBack(actor);
  assert.equal(puts.length, 0);
});

test('conflict: the dossier changed on AOTM; take theirs, or send mine', async () => {
  const dossiers = { 'c-1': j('roll20-blades.json') };
  const puts = aotm(dossiers);
  F.answers.push('new');
  const actor = await flows.importDossier('c-1');
  await actor.update({ 'system.stress.value': 7 });
  // Someone changes the dossier on AOTM.
  dossiers['c-1'].attribs.find((a) => a.name === 'coin').current = '9';
  F.answers.push((o) => { assert.match(o.window.title, /Conflict/); return 'theirs'; });
  await flows.sendBack(actor);
  assert.equal(puts.length, 0);
  assert.equal(actor.system.coins, 9, 'AOTM\'s value taken');
  assert.equal(actor.flags[MODULE].fingerprint, fingerprint(dossiers['c-1']));
  // Again, and this time send mine.
  dossiers['c-1'].attribs.find((a) => a.name === 'coin').current = '2';
  await actor.update({ 'system.stress.value': 8 });
  F.answers.push('mine', 'send');
  await flows.sendBack(actor);
  assert.equal(puts.length, 1);
  assert.equal(puts[0].attribs.find((a) => a.name === 'stress').current, '8');
  // Conflict, Cancel: nothing.
  dossiers['c-1'].name = 'Renamed on AOTM';
  F.answers.push(null);
  await flows.sendBack(actor);
  assert.equal(puts.length, 1);
});

test('a notes-only actor for a system without a mapping', async () => {
  world('swade');
  aotm({ 'c-2': { name: 'Wild Card', game: 'swade', system: { attributes: { agility: 'd8' } } } });
  F.answers.push('notes');
  const actor = await flows.importDossier('c-2');
  assert.equal(actor.name, 'Wild Card');
  assert.equal(actor.flags[MODULE].notesOnly, true);
  assert.match(F.asked[0].content, /NoMapping/);
});

test('Tabula\'s link is named on import', async () => {
  world('blades-in-the-dark', undefined, [{ id: MODULE }, { id: 'tabula-foundry' }]);
  const a = addActor({ name: 'Pell at the table', type: 'character', system: {} });
  game.settings.register('tabula-foundry', 'links', { default: { [a.id]: { seat: 's2', character: 'c-1', holder: 'foundry' } } });
  aotm({ 'c-1': j('roll20-blades.json') });
  F.answers.push('cancel');
  await flows.importDossier('c-1');
  assert.match(F.asked[0].content, /Tabula\.LinkedImport/);
});

test('re-import into the linked actor: Update', async () => {
  const dossiers = { 'c-1': j('roll20-blades.json') };
  aotm(dossiers);
  F.answers.push('new');
  const actor = await flows.importDossier('c-1');
  dossiers['c-1'].attribs.find((a) => a.name === 'stress').current = '4';
  F.answers.push(`update:${actor.id}`);
  await flows.importDossier('c-1');
  assert.equal(game.actors.length, 1);
  assert.equal(actor.system.stress.value, 4);
});

test('a system that refuses the AOTM sheet\'s own values gets the mapped ones', async () => {
  world('pf2e', ['ancestry', 'background', 'class', 'heritage', 'armor', 'weapon', 'equipment', 'consumable', 'feat', 'condition', 'treasure']);
  aotm({ 'c-3': j('aotm-pf2e.json') });
  globalThis.Actor.refuse = (d) => !!d.system?.skills;
  F.answers.push('new');
  const actor = await flows.importDossier('c-3');
  assert.equal(actor.system.attributes.hp.value, 21);
  assert.equal(actor.system.skills, undefined);
});
