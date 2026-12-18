// The vault's dialogs (DialogV2: Foundry 12 and 13). Each one has a way out: Cancel or Close.
import { deviceSignIn, windowSignIn, pasteToken, signOut, describeToken, callbackUrl } from './auth.js';
import { get, set } from './settings.js';
import { L, esc } from './i18n.js';
import { MAPPED_SYSTEMS } from './core/mapping.js';

const D = () => foundry.applications.api.DialogV2;
const elOf = (x) => (x instanceof HTMLElement ? x : x?.element || x?.[0] || null);
const formOf = (button, dialog) => button?.form || elOf(dialog)?.querySelector('form');
const field = (form, name) => form?.elements?.namedItem(name);
const CANCEL = () => ({ action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' });

async function choose({ title, content, buttons, width = 480, icon = 'fa-solid fa-vault' }) {
  const r = await D().wait({
    window: { title, icon },
    position: { width },
    content: `<div class="aotm-vault-dialog">${content}</div>`,
    buttons,
    rejectClose: false,
  });
  return r === 'cancel' || r === 'close' ? null : r;
}

const fmt = (v) => (v === undefined || v === null || v === '' ? '—' : typeof v === 'boolean' ? (v ? '✓' : '·') : String(v));
const when = (iso) => { try { return iso ? new Date(iso).toLocaleString(game.i18n.lang) : ''; } catch { return iso || ''; } };
const FORMAT = (f) => L(`Format.${f}`);

/** An error as words for the GM. */
export function explainError(e) {
  let origin = e?.url || '';
  try { origin = new URL(origin).origin; } catch { /* keep */ }
  const key = `AOTMVAULT.Error.${e?.code || 'server'}`;
  return game.i18n.has(key) ? game.i18n.format(key, { url: origin, status: e?.status ?? '', why: e?.message ?? '' }) : String(e?.message ?? e);
}

// ------------------------------------------------------------------ signing in

/** The three ways to sign in (as Tabula for Foundry VTT). Resolves true when signed in. */
export async function signIn() {
  const me = describeToken(get('token'));
  const state = me?.valid ? L('SignIn.SignedInAs', { user: me.user }) : me ? L('SignIn.Expired', { user: me.user }) : L('SignIn.NotSignedIn');
  const choice = await choose({
    title: L('SignIn.Title'),
    content: `<p class="aotm-vault-state">${esc(state)}</p><p>${esc(L('SignIn.Intro'))}</p>
      <ul class="aotm-vault-ways"><li><strong>${esc(L('SignIn.CodeTitle'))}</strong>: ${esc(L('SignIn.CodeHint'))}</li>
      <li><strong>${esc(L('SignIn.WindowTitle'))}</strong>: ${esc(L('SignIn.WindowHint', { url: callbackUrl() }))}</li>
      <li><strong>${esc(L('SignIn.PasteTitle'))}</strong>: ${esc(L('SignIn.PasteHint'))}</li></ul>`,
    buttons: [
      { action: 'code', label: L('SignIn.CodeTitle'), icon: 'fa-solid fa-key', default: true },
      { action: 'window', label: L('SignIn.WindowTitle'), icon: 'fa-solid fa-window-restore' },
      { action: 'paste', label: L('SignIn.PasteTitle'), icon: 'fa-solid fa-paste' },
      CANCEL(),
    ],
  });
  const auth = { issuer: get('issuer'), clientId: get('clientId') };
  try {
    if (choice === 'code') await codeSignIn(auth);
    else if (choice === 'window') await windowSignIn(auth);
    else if (choice === 'paste') { if (!(await pasteDialog())) return false; }
    else return false;
    ui.notifications.info(L('SignIn.Done', { user: describeToken(get('token'))?.user || '' }));
    return true;
  } catch (e) {
    if (e.code === 'cancelled') return false;
    const hint = e.code === 'device-off' ? L('SignIn.DeviceOff') : e.code === 'insecure' ? L('SignIn.Insecure') : '';
    ui.notifications.error(`${L('SignIn.Failed', { why: e.message })} ${hint}`, { permanent: !!hint });
    return false;
  }
}

export function signOutHere() { signOut(); return set('devUser', ''); }

async function codeSignIn(auth) {
  const stop = new AbortController();
  let dlg = null;
  let shown = null;
  const waiting = new Promise((resolve) => { shown = resolve; });
  const run = deviceSignIn({
    ...auth, signal: stop.signal,
    onCode: (c) => {
      dlg = new (D())({
        window: { title: L('SignIn.CodeTitle'), icon: 'fa-solid fa-key' },
        position: { width: 420 },
        content: `<div class="aotm-vault-dialog aotm-vault-code"><p>${esc(L('SignIn.CodeStep1'))}</p>
          <p class="aotm-vault-big"><a href="${esc(c.urlComplete)}" target="_blank" rel="noopener">${esc(c.url)}</a></p>
          <p>${esc(L('SignIn.CodeStep2'))}</p><p class="aotm-vault-big aotm-vault-usercode">${esc(c.code)}</p>
          <p class="aotm-vault-hint"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(L('SignIn.Waiting'))}</p></div>`,
        buttons: [{ action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark', callback: () => stop.abort() }],
      });
      dlg.addEventListener?.('close', () => stop.abort());
      dlg.render({ force: true });
      shown();
    },
  });
  try {
    return await run;
  } finally {
    await waiting.catch(() => {});
    try { if (dlg?.rendered) await dlg.close(); } catch { /* closed */ }
  }
}

async function pasteDialog() {
  const r = await choose({
    title: L('SignIn.PasteTitle'),
    content: `<div class="aotm-vault-form"><p>${esc(L('SignIn.PasteHelp'))}</p><textarea name="token" rows="5" placeholder="eyJ…"></textarea></div>`,
    buttons: [
      { action: 'ok', label: L('SignIn.Use'), icon: 'fa-solid fa-check', default: true, callback: (ev, b, d) => field(formOf(b, d), 'token')?.value || '' },
      CANCEL(),
    ],
  });
  if (!r) return false;
  pasteToken(r);
  return true;
}

// ------------------------------------------------------------------ importing

function tabulaNote(tabula) {
  if (!tabula?.length) return '';
  const names = tabula.map((t) => `${t.actor.name}${t.link?.seat ? ` (${t.link.seat})` : ''}`).join(', ');
  return `<p class="aotm-vault-note"><i class="fa-solid fa-people-group"></i> ${esc(L('Tabula.LinkedImport', { names }))}</p>`;
}

const list = (items, max = 12) => {
  if (!items.length) return '';
  const shown = items.slice(0, max).map((x) => `<li>${x}</li>`).join('');
  const more = items.length > max ? `<li>${esc(L('Dialog.More', { n: items.length - max }))}</li>` : '';
  return `<ul class="aotm-vault-list">${shown}${more}</ul>`;
};

/**
 * Asks how to import. Resolves to { act: 'new' | 'update' | 'notes', actorId } or null.
 */
export async function importDialog({ sheet, plan, linked, tabula, ctx }) {
  const name = esc(sheet.name || '?');
  const head = `<p><strong>${name}</strong> · ${esc(sheet.game || plan.game || '?')} · ${esc(FORMAT(plan.format))}</p>`;
  const linkedNote = linked.length ? `<p class="aotm-vault-note"><i class="fa-solid fa-link"></i> ${esc(L('Import.AlreadyLinked', { names: linked.map((a) => a.name).join(', ') }))}</p>` : '';
  const update = linked.map((a) => ({ action: `update:${a.id}`, label: L('Import.UpdateActor', { name: a.name }), icon: 'fa-solid fa-rotate' }));

  if (plan.mode === 'notes') {
    const why = plan.reason === 'other-game'
      ? L('Import.OtherGame', { game: plan.game, system: game.system.title })
      : plan.reason === 'other-system'
        ? L('Import.OtherSystem', { system: sheet._stats?.systemId || '?', here: game.system.title })
        : L('Import.NoMapping', { system: game.system.title, list: MAPPED_SYSTEMS.join(', ') });
    const r = await choose({
      title: L('Import.Title'),
      content: `${head}<p class="aotm-vault-warning"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(why)}</p><p>${esc(L('Import.NotesOffer'))}</p>${tabulaNote(tabula)}`,
      buttons: [{ action: 'notes', label: L('Import.NotesOnly'), icon: 'fa-solid fa-note-sticky', default: true }, CANCEL()],
    });
    return r === 'notes' ? { act: 'notes' } : null;
  }

  let body;
  if (plan.mode === 'foundry') {
    body = `<p>${esc(L('Import.AsIs', { system: game.system.title }))}</p>`;
  } else {
    const mapped = plan.mapped.map((m) => `${esc(m.label)}: <strong>${esc(fmt(m.value))}</strong>`);
    body = `<p>${esc(L('Import.Mapped', { n: plan.mapped.length, system: game.system.title }))}</p>${list(mapped)}`;
    if (plan.skipped.length) body += `<p>${esc(L('Import.Skipped'))}</p>${list(plan.skipped.map(esc))}`;
    if (plan.others) body += `<p class="aotm-vault-hint">${esc(L('Import.Others', { n: plan.others }))}</p>`;
  }
  const r = await choose({
    title: L('Import.Title'),
    width: 520,
    content: `${head}${body}${linkedNote}${tabulaNote(tabula)}<p class="aotm-vault-hint">${esc(L('Import.Hint'))}</p>`,
    buttons: [{ action: 'new', label: L('Import.NewActor'), icon: 'fa-solid fa-user-plus', default: true }, ...update, CANCEL()],
  });
  if (!r) return null;
  if (r.startsWith('update:')) return { act: 'update', actorId: r.slice(7) };
  return { act: 'new' };
}

/** After an import: what went in, and what the system did not keep. */
export async function keptReport({ actor, plan, lost }) {
  if (plan.mode !== 'mapped' || (!lost.length && !plan.skipped.length)) {
    ui.notifications.info(L('Import.Done', { name: actor.name }));
    actor.sheet?.render(true);
    return;
  }
  await choose({
    title: L('Import.DoneTitle'),
    content: `<p>${esc(L('Import.Done', { name: actor.name }))}</p>${lost.length ? `<p>${esc(L('Import.Lost'))}</p>${list(lost.map(esc))}` : ''}`,
    buttons: [{ action: 'open', label: L('Import.OpenSheet'), icon: 'fa-solid fa-id-card', default: true, callback: () => actor.sheet?.render(true) }, { action: 'close', label: L('Dialog.Close'), icon: 'fa-solid fa-xmark' }],
  });
}

// ------------------------------------------------------------------ sending back

/** Asks before sending: the changes, and what cannot go back. Resolves true to send. */
export async function sendDialog({ actor, plan, link, tabula }) {
  const changes = plan.changes.map((c) => `${esc(c.label)}: ${esc(fmt(c.from))} → <strong>${esc(fmt(c.to))}</strong>`);
  let body = `<p>${esc(L('Send.Intro', { name: actor.name, format: FORMAT(plan.format) }))}</p>`;
  body += changes.length ? list(changes, 20) : `<p class="aotm-vault-hint">${esc(L('Send.NoNamedChanges'))}</p>`;
  if (plan.otherFields) body += `<p class="aotm-vault-hint">${esc(L('Send.OtherFields', { n: plan.otherFields }))}</p>`;
  if (plan.items?.added?.length) body += `<p>${esc(L('Send.ItemsAdded', { list: plan.items.added.join(', ') }))}</p>`;
  if (plan.items?.removed?.length) body += `<p>${esc(L('Send.ItemsRemoved', { list: plan.items.removed.join(', ') }))}</p>`;
  if (plan.format !== 'foundry') {
    body += `<p class="aotm-vault-note"><i class="fa-solid fa-file-shield"></i> ${esc(L('Send.KeepsFormat', { format: FORMAT(plan.format) }))}</p>`;
    const derived = plan.unmapped.filter((u) => u.why === 'derived').map((u) => esc(u.label));
    const format = plan.unmapped.filter((u) => u.why === 'format').map((u) => esc(u.label));
    if (derived.length) body += `<p>${esc(L('Send.Derived'))}</p>${list(derived, 8)}`;
    if (format.length) body += `<p>${esc(L('Send.FormatCannot', { format: FORMAT(plan.format) }))}</p>${list(format, 8)}`;
    body += `<p class="aotm-vault-hint">${esc(L('Send.ItemsStay'))}</p>`;
  }
  if (tabula) body += `<p class="aotm-vault-note"><i class="fa-solid fa-people-group"></i> ${esc(L('Tabula.LinkedSend', { seat: tabula.seat || '?' }))}</p>`;
  body += `<p class="aotm-vault-hint">${esc(L('Send.LastSync', { when: when(link.syncedAt) }))}</p>`;
  const r = await choose({
    title: L('Send.Title'),
    width: 520,
    content: body,
    buttons: [{ action: 'send', label: L('Send.Send'), icon: 'fa-solid fa-cloud-arrow-up', default: true }, CANCEL()],
  });
  return r === 'send';
}

export async function nothingToSend({ actor }) {
  await choose({
    title: L('Send.Title'),
    content: `<p>${esc(L('Send.Nothing', { name: actor.name }))}</p>`,
    buttons: [{ action: 'close', label: L('Dialog.Close'), icon: 'fa-solid fa-xmark', default: true }],
  });
  return null;
}

/** The dossier changed on AOTM since the last sync: 'mine' | 'theirs' | null. */
export async function conflictDialog({ actor, link, changed }) {
  return choose({
    title: L('Conflict.Title'),
    width: 500,
    icon: 'fa-solid fa-code-merge',
    content: `<p class="aotm-vault-warning"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(L('Conflict.Intro', { name: actor.name, when: when(link.syncedAt) }))}</p>
      ${changed ? `<p>${esc(L('Conflict.Changed', { when: when(changed) }))}</p>` : ''}
      <ul class="aotm-vault-ways"><li><strong>${esc(L('Conflict.Mine'))}</strong>: ${esc(L('Conflict.MineHint'))}</li>
      <li><strong>${esc(L('Conflict.Theirs'))}</strong>: ${esc(L('Conflict.TheirsHint'))}</li></ul>`,
    buttons: [
      { action: 'mine', label: L('Conflict.Mine'), icon: 'fa-solid fa-cloud-arrow-up' },
      { action: 'theirs', label: L('Conflict.Theirs'), icon: 'fa-solid fa-cloud-arrow-down' },
      { ...CANCEL(), default: true },
    ],
  });
}
