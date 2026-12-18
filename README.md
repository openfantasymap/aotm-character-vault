# AOTM Character Vault

A Foundry VTT module (v12 and v13) that moves characters between
[Agents of the Multiverse](https://aotm.justplaybo.it) (AOTM, where players keep their character
dossiers) and Foundry worlds.

* **AOTM Vault** in the Actors directory lists your AOTM dossiers (name, game, party, last
  change) and imports one as an actor of this world's system.
* **Send back to AOTM** in a linked actor's sheet header puts the actor back in its dossier when
  the session is over, after showing what changes.

[Tabula for Foundry VTT](https://github.com/openfantasymap/tabula-foundry) keeps characters in
step with AOTM *during play*; the vault is for moving them *between* worlds and AOTM. Both can
link the same character, and the vault says so when they do.

## Signing in

The vault calls AOTM's API as you, with your AOTM (Zitadel) account, the same way Tabula does:

1. **Sign in with a code** (device authorization): a short code approved on any device. Needs
   AOTM's application (`336784454796257311`) to allow the *Device Code* grant.
2. **Sign-in window** (PKCE): works when the application lists
   `<your Foundry>/modules/aotm-character-vault/oidc-callback.html` as a redirect URI.
3. **Paste a token**: always works.

If Tabula for Foundry VTT is active and signed in with the same AOTM application, the vault uses
its sign-in. The token stays in this browser (a client setting), never in the world.

AOTM's API must accept calls from Foundry pages: set `AOTM_BEARER_CORS_ORIGINS=*` (or the list
of your Foundry addresses) on the API server. Those calls carry the bearer token only, never
cookies (AOTM's `core/cors.py`).

## Importing

| The dossier holds | In a world of the same system | Elsewhere |
|---|---|---|
| a **Foundry** sheet (`_stats.systemId`) | the actor as it is: ids, folders, ownership and links to other worlds taken out; pictures from other worlds or missing modules replaced | notes only |
| a **Roll20** sheet (`attribs`) | mapped through AOTM's slot table (below) | notes only |
| an **AOTM** sheet | its own Foundry-style values, with the slot table's on top (if the system refuses them, the slot table's values only) | notes only |
| a game the vault has no table for | — | notes only |

**Notes only**: an actor with the dossier's name and picture, and its raw values as a table in
the biography (or in a journal entry, for systems without a biography field).

The import asks first: it shows the format and every value it places, what could not be placed,
and whether the dossier is already linked here (then **Update** that actor instead of making a
new one). After the import it lists the values the system did not keep as they came (the ones
Foundry computes itself, such as a skill's total).

### Mappings

The mapping is AOTM's own: the slot tables in AOTM's charsheet (`rules.json`: each slot's
Foundry, Roll20 and AOTM path, plus the `aliases` its sheets use for playbooks, heritages,
looks, deities…), and its Roll20/AOTM path layer (`sheet-paths.ts`), vendored in `vendor/` with
`tools/vendor.mjs` (origins and commits in `vendor/VENDOR.md`).

| Foundry system | AOTM ruleset | Values |
|---|---|---|
| `dnd5e` | `dnd5e` | hit points, XP, money, the six abilities, conditions (as status effects), class and level, AC |
| `blades-in-the-dark` | `bitd` | stress, trauma and its conditions, coin, stash, playbook and attribute XP, the twelve actions, playbook, heritage, background, vice, look, items |
| `sta` | `sta1e` | stress, determination, reputation, attributes and disciplines |
| `pf1` | `pf1e` | hit points (and temporary, nonlethal), money, XP, level, conditions, class, race, details |
| `pf2e` | `pf2e` | hit points, hero and focus points, money, XP, level, the condition values, ancestry, background, class, details |
| `CoC7` | `coc7` | hit points, sanity, luck, magic points, cash, the characteristics, conditions, details (skills are items in Foundry: they stay in the dossier) |
| `scum-and-villainy`, `mosh` | `snv`, `mothership1e` | their slot tables too |

## Sending back

The sheet header of a linked actor (its owner's) has **Send back to AOTM**:

* **Asks first**: the changes value by value (before → after), the other changed fields, items
  added or removed; Cancel sends nothing.
* **Keeps the dossier's format**: a Roll20 or AOTM dossier stays one. Only the values the slot
  table maps are written, where that format keeps them (Roll20 attributes as text), and the
  dialog lists what could not go back (values Foundry computes; slots the format has no place
  for; items).
* **Conflicts**: if the dossier changed on AOTM since the import or the last sync (its
  fingerprint differs), the vault says when, and offers **Send mine anyway**, **Take AOTM's
  version** (the actor gets the dossier's values), or **Cancel**.

Linked actors keep `flags.aotm-character-vault`: `dossier` (the AOTM id), `format` (`foundry`,
`roll20`, `aotm`), `game`, `api`, `fingerprint` (of the dossier at the last sync), `syncedAt`,
and `remoteChanged` (AOTM's last change, when known).

## Settings

| Setting | Scope | Default |
|---|---|---|
| AOTM API address | world | `https://aotm.justplaybo.it/api` |
| Sign-in provider | world | `https://auth.fantasymaps.org` |
| AOTM application id | world | `336784454796257311` |

Test servers with `AOTM_AUTH_DISABLED` (no login): set the client setting
`game.settings.set("aotm-character-vault", "devUser", "<user>")`; the vault then sends
`X-Dev-User` instead of a token.

## API

`game.modules.get("aotm-character-vault").api`: `open()`, `importDossier(cid, {confirm})`,
`sendBack(actor)`, `linkOf(actor)`, `client()`, `who()`.

## Development

```sh
node --test test/*.test.mjs        # Node 22: the mapping, the AOTM client, the flows on a fake Foundry
node tools/vendor.mjs              # refresh vendor/ from the charsheet (bureau) and table-protocol
```

`test/fake-foundry.mjs` is Tabula for Foundry VTT's, with what the vault also touches. The
release workflow is the OFM modules' one (a `v*` tag builds `module.zip` and publishes).

No ad-like class names (`ad-`, `-ad`, `banner`, `sponsor`): ad blockers hide them.

## Licence

GPL-3.0-or-later (it carries AOTM's GPL slot tables and helpers; see `vendor/VENDOR.md`).
