// The mapping between dossiers and actors (pure logic).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planImport, planExport, fieldsOf, fixImg, fingerprint, notesPlan, gameOf, originOf, rulesetOf } from '../scripts/core/mapping.js';
import { TABLES } from '../vendor/slots/index.js';
import { pathTable } from '../vendor/aotm/sheet-paths.js';
import { getPath, setPath } from '../vendor/aotm/field-path.js';

const j = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const ctx = (systemId, extra = {}) => ({ systemId, worldId: 'here', modules: new Set(['dice-so-nice']), actorTypes: ['character', 'npc'], itemTypes: ['item', 'class', 'heritage', 'loot', 'weapon', 'equipment', 'treasure', 'ancestry', 'background', 'armor', 'consumable', 'feat', 'condition'], ...extra });

test('the six asked-for systems have a slot table, with values and descriptive fields', () => {
  for (const sys of ['dnd5e', 'blades-in-the-dark', 'sta', 'pf1', 'pf2e', 'CoC7']) {
    const r = rulesetOf(sys);
    assert.ok(r, sys);
    const f = fieldsOf(r);
    assert.ok(f.length >= 10, `${sys}: ${f.length} fields`);
    assert.ok(f.some((x) => x.kind === 'counter' || x.kind === 'track'), sys);
  }
  assert.equal(rulesetOf('swade'), null);
});

test('formats are told apart as AOTM does', () => {
  assert.equal(originOf(j('foundry-dnd5e.json')), 'foundry');
  assert.equal(originOf(j('roll20-blades.json')), 'roll20');
  assert.equal(originOf(j('aotm-pf2e.json')), 'aotm');
  assert.equal(gameOf({ _stats: { systemId: 'blades-in-the-dark' } }), 'bitd');
  assert.equal(gameOf({ _stats: { systemId: 'CoC7' } }), 'coc7');
});

test('a Foundry sheet of this system comes in as it is, without ids and foreign links', () => {
  const s = j('foundry-dnd5e.json');
  s._id = 'abcdefghijklmnop';
  s.aotm = 'c-1';
  s.folder = 'ffffffffffffffff';
  s.ownership = { default: 3 };
  s.img = 'worlds/elsewhere/portrait.webp';
  s.prototypeToken = { texture: { src: 'modules/gone/token.png' }, actorLink: true };
  s.flags = { 'aotm-character-vault': { dossier: 'old' }, other: { keep: 1 } };
  s.items[0].img = 'https://example.org/a.png';
  s.items[1].img = 'systems/pf2e/icons/x.svg';
  s.items[1]._id = 'not-an-id';
  const p = planImport(s, ctx('dnd5e'));
  assert.equal(p.mode, 'foundry');
  const a = p.actor;
  for (const k of ['_id', 'aotm', 'game', 'folder', 'ownership', '_stats']) assert.ok(!(k in a), k);
  assert.equal(a.img, 'icons/svg/mystery-man.svg');
  assert.equal(a.prototypeToken.texture.src, 'icons/svg/mystery-man.svg');
  assert.equal(a.prototypeToken.actorLink, true, 'a character keeps its linked token');
  assert.deepEqual(a.flags, { other: { keep: 1 } });
  assert.equal(a.items[0].img, 'https://example.org/a.png');
  assert.equal(a.items[1].img, 'icons/svg/item-bag.svg');
  assert.ok(!('_id' in a.items[1]));
  assert.equal(a.system.attributes.hp.value, s.system.attributes.hp.value);
});

test('images: what exists here stays', () => {
  const c = ctx('dnd5e');
  assert.equal(fixImg('worlds/here/a.png', c), 'worlds/here/a.png');
  assert.equal(fixImg('modules/dice-so-nice/a.png', c), 'modules/dice-so-nice/a.png');
  assert.equal(fixImg('systems/dnd5e/a.svg', c), 'systems/dnd5e/a.svg');
  assert.equal(fixImg('icons/svg/d20.svg', c), 'icons/svg/d20.svg');
  assert.equal(fixImg('', c, 'item'), 'icons/svg/item-bag.svg');
});

test('a Roll20 Blades sheet goes through the slot table', () => {
  const p = planImport(j('roll20-blades.json'), ctx('blades-in-the-dark'));
  assert.equal(p.mode, 'mapped');
  const s = p.actor.system;
  assert.equal(p.actor.name, 'Pell Orrin');
  assert.equal(s.stress.value, 2);
  assert.equal(s.coins, 3);
  assert.equal(s.coins_stashed, 4);
  assert.equal(s.experience, 5);
  assert.equal(s.attributes.prowess.skills.skirmish.value, 2);
  assert.equal(s.look, 'Tall, scarred, quiet');
  const items = p.actor.items.map((i) => `${i.type}:${i.name}`);
  assert.ok(items.includes('class:Cutter'), items.join());
  assert.ok(items.includes('heritage:Iruvia'));
  assert.ok(items.includes('item:Heavy weapon'));
  assert.ok(p.others >= 1);
  assert.ok(p.mapped.some((m) => m.label === 'Stress'));
});

test('an AOTM PF2e sheet keeps its own Foundry-style values, and the table\'s go over them', () => {
  const p = planImport(j('aotm-pf2e.json'), ctx('pf2e'));
  assert.equal(p.mode, 'mapped');
  assert.equal(p.actor.system.attributes.hp.value, 21);
  assert.equal(p.actor.system.skills.acrobatics.rank, 1);
  assert.equal(p.actor.system.details.level.value, 2);
  assert.ok(!('abilities' in p.actor.system), 'nulls dropped');
  assert.ok(!p.actor.system.skills.acrobatics.value, 'no derived totals written');
  assert.ok(p.actor.items.some((i) => i.type === 'class' && i.name === 'Ranger'));
  assert.equal(p.strict.system.attributes.hp.value, 21);
  assert.equal(p.strict.system.skills, undefined, 'strict: the table only');
});

test('other games and unmapped systems are offered as notes', () => {
  assert.equal(planImport(j('foundry-dnd5e.json'), ctx('pf2e')).reason, 'other-game');
  const swade = planImport({ name: 'Wild', game: 'swade', system: { x: 1 } }, ctx('swade'));
  assert.equal(swade.mode, 'notes');
  assert.equal(swade.reason, 'no-mapping');
  const n = notesPlan({ name: '<Wild>', game: 'swade', system: { trait: '<b>bold</b>' } }, ctx('swade'), 'system.details.biography.value');
  assert.match(n.actor.system.details.biography.value, /&lt;b&gt;bold/);
  assert.equal(n.actor.name, '<Wild>');
  const r20 = notesPlan(j('roll20-blades.json'), ctx('swade'), null);
  assert.match(r20.html, /playbook/);
});

test('sending back a Roll20 sheet keeps it a Roll20 sheet and writes only the mapped values', () => {
  const dossier = j('roll20-blades.json');
  const imported = planImport(dossier, ctx('blades-in-the-dark')).actor;
  const actor = structuredClone(imported);
  actor.system.stress.value = 5;
  actor.system.coins = 1;
  actor.system.notes = 'a Foundry-only field';
  const ex = planExport(dossier, actor, { systemId: 'blades-in-the-dark' });
  assert.equal(ex.format, 'roll20');
  assert.ok(Array.isArray(ex.data.attribs));
  const at = (n) => ex.data.attribs.find((a) => a.name === n);
  assert.equal(at('stress').current, '5');
  assert.equal(at('stress').max, '9');
  assert.equal(at('coin').current, '1');
  assert.equal(at('playbook').current, 'Cutter');
  assert.deepEqual(ex.changes.map((c) => c.label).sort(), ['Coin', 'Stress']);
  assert.equal(ex.data.attribs.length, dossier.attribs.length, 'no attributes made up');
  assert.ok(!('system' in ex.data), 'nothing written outside the attributes');
  // A value the sheet had no attribute for yet goes in a new attribute, never outside them.
  actor.system.healing_clock = { value: 2 };
  const ex2 = planExport(dossier, actor, { systemId: 'blades-in-the-dark' });
  assert.equal(ex2.data.attribs.find((a) => a.name === 'healing_clock')?.current, '2');
  assert.ok(!('system' in ex2.data));
  assert.equal(originOf(ex.data), 'roll20');
});

test('sending back a Foundry sheet sends the actor, and names the changes', () => {
  const dossier = j('foundry-dnd5e.json');
  dossier.aotm = 'c-9';
  const actor = planImport(dossier, ctx('dnd5e')).actor;
  actor._id = 'abcdefghijklmnop';
  actor._stats = dossier._stats;
  actor.system.attributes.hp.value = 3;
  actor.system.details.trait = 'changed';
  actor.flags = { 'aotm-character-vault': { dossier: 'c-9' } };
  const ex = planExport(dossier, actor, { systemId: 'dnd5e' });
  assert.equal(ex.format, 'foundry');
  assert.equal(ex.data.aotm, 'c-9');
  assert.ok(!('_id' in ex.data));
  assert.ok(!ex.data.flags['aotm-character-vault']);
  assert.ok(ex.changes.some((c) => c.label === 'Hit Points' && c.to === 3), JSON.stringify(ex.changes));
  assert.ok(ex.otherFields >= 1);
});

test('sending back an AOTM PF2e sheet keeps its format', () => {
  const dossier = j('aotm-pf2e.json');
  const actor = planImport(dossier, ctx('pf2e')).actor;
  actor._stats = { systemId: 'pf2e' };
  actor.system.attributes.hp.value = 9;
  const ex = planExport(dossier, actor, { systemId: 'pf2e' });
  assert.equal(ex.format, 'aotm');
  assert.equal(originOf(ex.data), 'aotm', 'no _stats added');
  assert.equal(ex.data.system.attributes.hp.value, 9);
  assert.equal(ex.data.system.skills.acrobatics.rank, 1);
  assert.ok(ex.changes.some((c) => c.to === 9));
});

test('D&D 5e conditions go in and out as status effects', () => {
  const sheet = { name: 'R', game: 'dnd5e', attribs: [{ name: 'hp', current: '7', max: '10' }, { name: 'condition_prone', current: 'on', max: '' }] };
  const p = planImport(sheet, ctx('dnd5e'));
  assert.deepEqual(p.statuses, ['prone']);
  assert.equal(p.actor.system.attributes.hp.value, 7);
  const ex = planExport(sheet, p.actor, { systemId: 'dnd5e', statuses: new Set(['stunned']) });
  const at = (n) => ex.data.attribs.find((a) => a.name === n)?.current;
  assert.equal(at('condition_prone'), '0');
  assert.equal(at('condition_stunned'), 'on');
});

test('every Roll20 path of the six systems makes the round trip', () => {
  for (const sys of ['dnd5e', 'blades-in-the-dark', 'sta', 'pf1', 'pf2e', 'CoC7']) {
    const ruleset = rulesetOf(sys);
    const pt = pathTable(TABLES[ruleset]).roll20 || {};
    const sheet = { name: 'Round', game: ruleset, attribs: [] };
    let n = 0;
    for (const [, e] of Object.entries(pt)) {
      if (typeof e.to !== 'string' || !e.to.startsWith('@') || e.to.includes('.max')) continue;
      const name = e.to.slice(1);
      if (sheet.attribs.some((a) => a.name === name)) continue;
      sheet.attribs.push({ name, current: e.kind === 'flag' ? '0' : String(++n), max: '' });
    }
    const p = planImport(sheet, ctx(sys));
    assert.equal(p.mode, 'mapped', sys);
    assert.ok(p.mapped.length > 3, `${sys}: ${p.mapped.length}`);
    // Nothing changed in Foundry: nothing to send.
    const same = planExport(sheet, p.actor, { systemId: sys, statuses: new Set() });
    assert.deepEqual(same.changes, [], `${sys}: ${JSON.stringify(same.changes.slice(0, 3))}`);
    // One change: one change.
    const hp = fieldsOf(ruleset).find((f) => f.slot?.startsWith('tracks.') && !f.max && getPath(p.actor, f.path) !== undefined);
    if (!hp) continue;
    const a = structuredClone(p.actor);
    setPath(a, hp.path, Number(getPath(a, hp.path)) + 1);
    const ex = planExport(sheet, a, { systemId: sys, statuses: new Set() });
    assert.equal(ex.changes.length, 1, `${sys}: ${JSON.stringify(ex.changes)}`);
  }
});

test('fingerprints ignore key order and see any change', () => {
  assert.equal(fingerprint({ a: 1, b: { c: [1, 2], d: 'x' } }), fingerprint({ b: { d: 'x', c: [1, 2] }, a: 1 }));
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 2 }));
  assert.notEqual(fingerprint({ a: [1, 2] }), fingerprint({ a: [2, 1] }));
});
