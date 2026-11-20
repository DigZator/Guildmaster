# tests

The offline safety net. Nothing here connects to Discord or Notion, and nothing writes to `data/`: dummy secrets are forced, stores are injected, and tests that drive real handlers run in child processes with the network blocked and an explicit exit.

## Commands

- `npm run lint` - ESLint (`no-undef` and `no-unused-vars` are errors), plus the local rules: the feature import boundaries (`tests/tools/eslintBoundaries.js`) and no bare `64` as a `flags` value (use `EPHEMERAL`).
- `npm run typecheck` - `tsc --checkJs` as a ratchet: the known findings are in `snapshots/typecheck-baseline.json`; a new finding fails. `npm run typecheck:update` accepts the current findings after review.
- `npm test` - runs every `tests/*.test.js` with the built-in `node:test` runner. `TEST_TIMEOUT_MS` (default 15 minutes) and `TEST_CONCURRENCY` help on a small machine; a timeout is reported as a timeout (exit 2), not as a failing test.
- `npm run verify` - lint, type check, then tests.
- `npm run snapshots:update` - regenerates `tests/snapshots/*.json`. Review the git diff before committing.

A failing snapshot test is not always a bug: if the change is intended, update the snapshot and commit the diff with the code change.

## What each test guards

| Test | Guards |
|---|---|
| `smoke` | every module loads, every relative `require` resolves, every imported name is exported, every command has a handler, button routes resolve through the real router |
| `contract` | the exact command payload sent to Discord (array order included), the `/help` text and the order of its groups and families, the routing, customId and permission inventory |
| `customId` | encode/decode round trips of the customId encoders, the 100-character limit, and that each prefix is routed |
| `auth` | `shared/auth` answers exactly like the old access helpers for every role and channel combination (the old helpers live on as frozen references in `tests/helpers/legacy/`); unknown policies throw; `validate()` catches bad config |
| `permissions` | who passed each check of the old `isAdminChannel` helper (kept in `tests/helpers/legacy/`), including its documented quirks |
| `router` | `core/registry.js` and `core/router.js`: manifests are validated (a policy on every route, no duplicates or overlapping prefixes), routes are found and their policy enforced, and each kind (command, button, modal, select) keeps its own unmatched, error and expired behavior |
| `manifests` | the feature manifests cover exactly the routes in the routing inventory, every gate agrees with the route-permission snapshot, and the enforced routes are exactly the pinned list |
| `boot` | every interaction kind has exactly one router, and the old routers are gone |
| `startupWiring` | what each feature registers at startup (`init` of every manifest, in the order of `features/index.js`), checked with a fake client |
| `handlers` | each command still runs the handler it ran before (a hash of each handler's source, require paths blanked) |
| `handlerAccess` | the access checks that live inside handlers (the `/config` and direct line buttons, ticket staff), each asked as seven different people |
| `routePermissions` | every command, subcommand, button, select and modal driven through the real router by eleven fake members; records what each member gets back |
| `autocomplete` | fires an autocomplete for every command, subcommand and option as three kinds of member and compares which handler ran and what was offered; also pins today's behavior that autocomplete is not permission-checked (see `POST_REFACTOR.md`) |
| `boundaries` | the feature import rules (a feature is reached only through its `index.js`; `shared/` never imports a feature) and that the whole source obeys them |
| `featurePaths` | the absolute location of every data path that is written relative to a file, so a move cannot change what the bot reads or writes |
| `channelMap`, `mappings`, `roleVars`, `configCommand` | the saved channel map behind `/config`, the channel mapping registry and startup report (and that `.env.example` covers every variable the code reads), the role-variable warning, and `/config` itself |
| `leagueRouter`, `leagueHelp` | which handler each `/league` group and subcommand reaches; that the league's `/help` data stays plain data |
| `downtimeCommand` | the replies of `/league downtime` in the cases that need no outside service (golden file in `snapshots/downtimeCommand.json`; re-record on purpose with `GOLDEN_UPDATE=1`) |
| `ticketClose` | who can close a ticket: `/ticket close` and its feedback form work for anyone in the ticket's own channel, the form is refused from other channels unless the person is staff or the raiser, and the Close button is still for staff and the raiser only (the route snapshot cannot show this: its fake channel has no ticket) |
| `listGames` | who sees games that are not released yet (a view, which the route snapshot cannot show) |
| `channelFileReview` | the channel-filing review message, its Proceed modal and button ids, for four sample jobs |
| `transcript` | the shared transcript engine: what it prints, how it cuts messages, what it reposts, its size limits |
| `registrationConstants` | the three registration texts that are written into Notion, character for character |
| `ephemeral` | `EPHEMERAL` is exactly the number Discord expects, and the source does not use the bare number |

## Snapshots

`tests/snapshots/`: `commands.json`, `help.json`, `inventory.json`, `routePermissions.json`, `autocomplete.json`, `handlers.json`, `typecheck-baseline.json`, plus the hand-managed `channelFileReview.json` and `downtimeCommand.json`.

## Not covered

How the bot behaves against a real Discord server, your `data/`, `.env` or Notion. After a change that touches those, walk the affected commands by hand.
