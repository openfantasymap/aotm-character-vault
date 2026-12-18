// The AOTM Vault window: the signed-in user's dossiers (name, game, party, last change), with
// Import. ApplicationV2 (Foundry 12 and 13).
import { client, who, tabulaActorsOf } from './auth-state.js';
import { importDossier, actorsLinkedTo, hasMapping } from './flows.js';
import { signIn, signOutHere, explainError } from './dialogs.js';
import { gameOfSystem } from './core/mapping.js';
import { MODULE, get, set } from './settings.js';
import { L } from './i18n.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class VaultApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'aotm-vault',
    classes: ['aotm-vault'],
    window: { title: 'AOTMVAULT.Vault.Title', icon: 'fa-solid fa-vault', resizable: true },
    position: { width: 760, height: 'auto' },
    actions: {
      signIn: VaultApp.#signIn,
      signOut: VaultApp.#signOut,
      refresh: VaultApp.#refresh,
      import: VaultApp.#import,
      toggleGame: VaultApp.#toggleGame,
      closeVault: VaultApp.#close,
    },
  };

  static PARTS = { main: { template: `modules/${MODULE}/templates/vault.hbs` } };

  constructor(options = {}) {
    super(options);
    this.view = { loading: true };
  }

  async _prepareContext() {
    const v = this.view;
    const game_ = gameOfSystem(game.system.id);
    const only = !!get('onlyThisGame');
    const rows = (v.rows || []).filter((r) => !only || r.game === game_).map((r) => {
      const linked = actorsLinkedTo(r.id);
      const tabula = tabulaActorsOf(r.id);
      const same = r.game === game_;
      return {
        ...r,
        changed: r.last_used ? new Date(r.last_used).toLocaleString(game.i18n.lang) : '—',
        parties: (v.parties?.[r.id] || []).join(', ') || '—',
        linked: linked.map((a) => a.name).join(', '),
        tabula: tabula.map((t) => t.actor.name).join(', '),
        fit: same ? (hasMapping() ? 'mapped' : 'notes') : 'other',
        fitLabel: same ? (hasMapping() ? L('Vault.FitYes') : L('Vault.FitNotes')) : L('Vault.FitOther'),
      };
    });
    return {
      loading: v.loading,
      error: v.error,
      signedOut: v.signedOut,
      who: v.who,
      via: v.who ? L(`Vault.Via.${v.who.via}`) : '',
      api: get('api'),
      rows,
      empty: !v.loading && !v.error && !v.signedOut && !rows.length,
      only,
      system: game.system.title,
      noMapping: !hasMapping(),
      hiddenCount: (v.rows || []).length - rows.length,
    };
  }

  async load() {
    this.view = { ...this.view, loading: true, error: null };
    if (this.rendered) await this.render();
    const me = await who();
    if (!me) {
      this.view = { loading: false, signedOut: true };
      return this.render({ force: true });
    }
    try {
      const api = client();
      const [chars, parties] = await Promise.all([api.characters(), api.parties().catch(() => [])]);
      const byChar = {};
      for (const p of parties || []) for (const cid of p.my_characters || []) (byChar[cid] ||= []).push(p.name);
      this.view = { loading: false, who: me, rows: chars || [], parties: byChar };
    } catch (e) {
      this.view = { loading: false, who: me, error: explainError(e), signedOut: e.code === 'unauthorized' || e.code === 'signin' };
    }
    return this.render({ force: true });
  }

  static async #signIn() {
    if (await signIn()) this.load();
  }

  static async #signOut() {
    await signOutHere();
    this.load();
  }

  static #refresh() { this.load(); }

  static async #import(event, target) {
    const cid = target.dataset.cid;
    const row = (this.view.rows || []).find((r) => r.id === cid);
    target.disabled = true;
    try {
      const actor = await importDossier(cid, { row });
      if (actor) this.render();
    } finally {
      target.disabled = false;
    }
  }

  static async #toggleGame(event, target) {
    await set('onlyThisGame', !!target.checked);
    this.render();
  }

  static #close() { this.close(); }
}

let app = null;
/** Opens (or brings forward) the vault and loads the list. */
export function openVault() {
  if (!app) app = new VaultApp();
  app.render({ force: true });
  app.load();
  return app;
}
