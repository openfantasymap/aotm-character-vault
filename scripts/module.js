// AOTM Character Vault: move characters between Agents of the Multiverse (AOTM) and Foundry.
//
// * "AOTM Vault" in the Actors directory lists the signed-in user's dossiers and imports one as
//   an actor of this world's system.
// * "Send back to AOTM" in a linked actor's sheet header puts the actor back in its dossier
//   (asking first, warning when the dossier changed meanwhile).
// Tabula for Foundry VTT keeps characters in step during play; the vault moves them between
// worlds and AOTM. Both can link the same character.
import { registerSettings, MODULE } from './settings.js';
import { openVault, VaultApp } from './vault.js';
import { importDossier, sendBack, linkOf, worldCtx } from './flows.js';
import { client, who } from './auth-state.js';
import { L } from './i18n.js';

const canImport = () => game.user.isGM || game.user.can?.('ACTOR_CREATE');

Hooks.once('init', () => {
  registerSettings();
});

Hooks.once('ready', () => {
  game.modules.get(MODULE).api = { open: openVault, importDossier, sendBack, linkOf, client, who, worldCtx, VaultApp };
});

// The button in the Actors directory (v12: jQuery; v13: an element).
Hooks.on('renderActorDirectory', (app, html) => {
  if (!canImport()) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector('.aotm-vault-open-button')) return;
  const actions = root.querySelector('.header-actions') || root.querySelector('.directory-header');
  if (!actions) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'aotm-vault-open-button';
  b.innerHTML = `<i class="fa-solid fa-vault"></i> ${L('Vault.Button')}`;
  b.addEventListener('click', (ev) => { ev.preventDefault(); openVault(); });
  actions.append(b);
});

const sendable = (actor) => actor && linkOf(actor) && !linkOf(actor).notesOnly && actor.isOwner;

// "Send back to AOTM" in the sheet header: v12 (and v13's older sheets) …
Hooks.on('getActorSheetHeaderButtons', (app, buttons) => {
  const actor = app.document ?? app.actor;
  if (!sendable(actor)) return;
  buttons.unshift({ label: L('Send.Button'), class: 'aotm-vault-send', icon: 'fa-solid fa-cloud-arrow-up', onclick: () => sendBack(actor) });
});

// … and v13's ApplicationV2 sheets (the menu under the window's controls).
Hooks.on('getHeaderControlsActorSheetV2', (app, controls) => {
  const actor = app.document;
  if (!sendable(actor)) return;
  controls.unshift({ action: 'aotmVaultSend', icon: 'fa-solid fa-cloud-arrow-up', label: 'AOTMVAULT.Send.Button', onClick: () => sendBack(actor) });
});
