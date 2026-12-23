# Guildmaster — Discord Bot Documentation

**Package name:** `tlr-discord-bot`
**Runtime:** Node.js, [discord.js](https://discord.js.org/) v14
**Purpose:** A server-management and TTRPG "league" economy bot for a D&D-focused Discord community — game scheduling, ticketing, RSS announcements, anonymous messaging, channel archiving, and a full player economy (characters, inventory, shop, marketplace, downtime, quests) backed by Notion.

---

## 1. Overview

Guildmaster is organized around five command surfaces:

| Surface | Slash command | Audience |
|---|---|---|
| Player | `/list_games`, `/get_players`, `/game_info`, `/ping` | Everyone |
| Server Admin | `/create_campaign`, `/announce_game`, `/edit_game`, `/schedule_activation`, `/rss`, `/anon_msg`, `/ticket`, `/archive`, `/archive-config`, `/the_long_rest` | Server staff |
| League (Player) | `/league ...` | Players participating in the D&D league |
| League DM | `/leaguedm ...` | Dungeon Masters running league quests |
| League Admin | `/leagueadmin ...` | League economy administrators |

The bot maintains its own local JSON data store (`/data`) for tickets, RSS feeds, shop stock, catalogues, downtime, anonymous messages, and pending-action queues, and syncs the League character economy with a **Notion** workspace (characters, inventory, quest log, downtime, trades).

---

## 2. Project Structure

```
.
├── index.js                  Entry point: environment, saved channel map, client, error handlers, core/boot, login
├── client.js                 Discord.js Client instance + intents
├── deploy-commands.js        Registers all slash commands to a guild (assembled from each feature's definitions)
├── helpData.js               Content shown by /help (assembled from each feature's help)
│
├── core/                     Startup and routing
│   ├── boot.js                 Builds the registry, installs the router, runs each feature's init
│   ├── registry.js             Collects the feature manifests and validates them
│   ├── router.js               The one interactionCreate listener
│   ├── manifest.js             route() / routes() helpers used by manifests
│   └── channelMap.js, mappings.js, mappingCheck.js, roleVars.js
│                               Channel mapping (/config), the startup report, role-variable warnings
├── features/                 One folder per feature (see §4)
│   └── index.js                The list of feature manifests; its order is the startup order
├── shared/                   Pieces more than one feature uses
│   ├── auth/                   Named access policies (see §4)
│   ├── data-access/            jsonStore, the games cache and its alert
│   ├── transcript/             The transcript engine (tickets, direct lines, channel filing)
│   ├── archive/, ticketConfig/ Archive channel helper and setting; per-guild ticket settings
│   └── utilities/              errorReporter, interactionLock, dateFormat, downloadAttachment, EPHEMERAL
├── data/                     Runtime JSON state (git-ignored, except a few static files). The live state files are reached through `shared/data-access/paths.js` (`statePath()`), which uses `GUILDMASTER_STATE_DIR`, else `state/` if that folder exists, else `data/`
├── tests/                    The offline safety net (see tests/README.md)
├── scripts/                  Diagnostics. Only art-thread.js (character-art archive thread logic) is tracked
├── test/                     Local ad hoc dev scripts (git-ignored)
└── temp/                     Scratch space for attachments and staging (git-ignored)
```

### Entry flow (`index.js`)
On boot, the bot:
1. Loads environment variables (`dotenv`), then applies the channel mappings saved with `/config` (they override `.env`).
2. Builds the Discord client and registers global error handlers (`unhandledRejection`, `uncaughtException`, `error`).
3. Logs the role-variable report (a warning for each role variable that is not set).
4. Calls `core/boot.js`, which builds the registry from `features/index.js`, installs the interaction router, then runs each feature's `init(client)` (the `init` in its `manifest.js`) to start its flows, schedulers and watchers (see §4 and §6).
5. Refreshes the games cache once logged in (`clientReady`).
6. Logs in with `DISCORD_TOKEN`.

Slash commands themselves are **not** auto-registered on boot: they're deployed separately via `node deploy-commands.js` (see §9).

---

## 3. Environment Variables

Defined in `.env.example`; copy to `.env` and fill in before running.

**Core Discord**
`DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`, `DEV_MODE`

**Keep Alive**
`KEEP_ALIVE_METHOD` — how kept-alive threads have their archive timer reset: `quiet` (default; flips the thread's auto-archive duration and back, invisible) or `message` (posts a short message in the thread and deletes it). Unknown values fall back to `quiet`.

**Notion integration**
`NOTION_TOKEN`, `DATABASE_ID`, `SEATBASE_ID`, `DATASOURCE_ID`, `SEATS_DATASOURCE_ID`
`LEAGUE_CHARACTERS_DB_ID`, `LEAGUE_INVENTORY_DB_ID`, `LEAGUE_QUEST_LOG_DB_ID`, `LEAGUE_DOWNTIME_DB_ID`, `LEAGUE_TRADES_DB_ID`, `GUILD_SHOP_DB_ID`, `PLAYER_MARKETPLACE_DB_ID`

**Channel IDs** (used to route bot output)
`TRAP_CHANNEL_ID`, `BOT_LOG_CHANNEL_ID`, `INCIDENT_REPORT_CHANNEL_ID`, `QUEST_BOARD_CHANNEL_ID`, `GUILDMASTER_CTRL_CHANNEL_ID`, `BOT_DEBUGGING_CHANNEL_ID`, `THE_LONG_REST_CHANNEL_ID`, `TLR_CONTROL_CHANNEL_ID`, `FEEDS_CHANNEL_ID`, `TLR_SUBMISSION_CHANNEL_ID`, `LEAGUE_PROFILES_FORUM_ID`, `LEAGUE_ADMIN_CHANNEL_ID`, `LEAGUE_ART_ARCHIVE_THREAD_ID`

**Roles**
`DM_ROLE_ID`, `LEAGUE_PLAYERS_ROLE_ID`, `CLERK_OF_MORTAL_AFFAIRS_ROLE_ID`, `ADMINS_ROLE_ID`, `CLANKERS_ROLE_ID`, `GRV_ROLE_ID`, `CMD_ROLE_ID`, `INVENTORY_ROLE_ID`, `ADVENTURER_ROLE_ID`

**Third-party**
`FILLOUT_API_KEY`, `FILLOUT_FORM_ID` (Fillout.com form integration)

`DEV_MODE=true` reroutes some output (e.g. the quest board / scheduler pings) to `BOT_DEBUGGING_CHANNEL_ID` instead of production channels — useful for testing without spamming live channels.

---

## 4. Interaction Dispatch and Features

### 4.1 How an interaction travels
All Discord interactions (slash commands, autocomplete, buttons, modals, select menus) go through **one** `interactionCreate` listener, `core/router.js`.

1. At startup `core/registry.js` collects every feature's manifest and validates it. A route with no policy, a duplicate, overlapping prefixes or an unknown policy stops the bot from starting, and all problems are listed together.
2. For each interaction the router finds the route: a command by name (a subcommand can have its own route), a button, modal or select by exact `customId` and then by prefix, an autocomplete by its command.
3. The router checks the route's **access policy**. If the caller fails it, they get the route's refusal text (or `❌ You do not have permission to use this command.`) and the handler never runs. For autocomplete a refusal is an empty list.
4. The handler runs with `(interaction, client)`. Errors, expired interactions and unmatched routes are handled in one place, per kind.

### 4.2 Manifests and access policies
Each feature declares its routes in `features/<name>/manifest.js`: `{ name, commands, buttons, modals, selects, userSelects, init? }`. Every route names a `policy` on purpose (`open` is a visible decision, never a default). A route may also carry `denied` (its refusal text) and `gate` (documentation of a check that still lives inside the handler; never enforced).

`shared/auth/policies.js` holds the named policies (eleven). `auth.can(policy, interaction)` reads roles and channels from the environment each time it is called, and an unknown policy name throws instead of silently denying.

| Policy | Who passes |
|---|---|
| `open` | everyone |
| `admin` | the Admins role |
| `admin_ctrl` | the Admins role **and** standing in the control channel (a thread counts as its parent); used by `/config`, `/rss`, `/anon_msg`, `/schedule_activation`, `/the_long_rest setup` and `reindex`, and the `/ticket` admin subcommands except `setup` |
| `admin_ctrl_or_discord_admin` | the Admins role in the control channel, **or** Discord's Administrator permission from any channel (`/verification`) |
| `admin_or_discord_admin` | the Admins role **or** Discord's Administrator permission, from any channel (the `/verification pending` pager buttons) |
| `bot_legacy`, `league_legacy` | role **or** channel; the combine mode can be overridden with `ADMIN_CHECK_MODE_BOT` / `ADMIN_CHECK_MODE_LEAGUE` in `.env` |
| `grv`, `cmd` | the Grievance role, the CMD role (the Admins role satisfies neither) |
| `adventurer` | the Adventurer role (the Admins role does not satisfy it on its own); used by `/the_long_rest add`, `/keep_alive` and `/league create` (and its form) |
| `league_player` | the League Players role **or** the Admins role; used by `/league` (everything except `create`), its autocomplete, buttons, forms and selects. The bot grants League Players when a character has been created (`features/league/character/createSubmit.js`) |
| `dm` | the DM role and nothing else; used by the `/leaguedm` autocomplete (its handlers check the DM role inside themselves) |
| `tlr_mod` | Admins or Clerk of Mortal Affairs (The Long Rest moderators) |

Some checks deliberately stay inside handlers because they are not plain role checks (ticket staff and raiser rules, the memorial author-or-moderator rule, the per-action active-character checks of the league). Those handlers ask `auth.can(...)` themselves.

### 4.3 Features
Each feature lives in `features/<name>/` and is reached from outside only through its `index.js`, which exports its slash `definitions`, its `/help` text and a lazily loaded `manifest`. Lint enforces this (features import other features only through `index.js`; `shared/` never imports a feature).

| Feature | Folder | What it holds |
|---|---|---|
| General | `features/general/` | `/ping`, `/help` (autocomplete), `/keep_alive` (Adventurers only; it also switches Keep Alive off), the thread alert log and activity report, the trap channel |
| Games | `features/games/` | `/list_games`, `/game_info`, `/get_players`, `/announce_game`, `/edit_game`, `/create_campaign`, `/manipulate_table` (`tableAdmin/`), `/schedule_activation` (`activation/`), the games cache watcher |
| League | `features/league/` | `/league`, `/leaguedm`, `/leagueadmin`: character, inventory, shop and marketplace, downtime, quests, grants and approvals, the Notion data layer (`notion/`), the 5etools catalogue |
| Messaging | `features/messaging/` | `/rss` (`rss/`), `/anon_msg` (`anon/`) |
| Tickets | `features/tickets/` | `/ticket`, the dashboard and its watcher |
| Direct line | `features/directLine/` | `/direct_line` |
| Archive | `features/archive/` | `/archive`, `/archive-config` |
| Channel file | `features/channelFile/` | `/channel_file` and the filing engine (`filer/`) |
| Verification | `features/verification/` | `/verification` (Admins role in the control channel, or Discord Administrator anywhere) |
| The Long Rest | `features/theLongRest/` | `/the_long_rest` memorials |
| Config | `features/config/` | `/config` (the channel mappings; Admins role, in the control channel) |

Typical files in a feature: `definitions.js` (the `SlashCommandBuilder` blocks), `help.js` (its `/help` families), `manifest.js` (its routes and `init`), `command.js` and the handlers, stores and flows it owns.

Multi-step, message-driven flows (not just component-driven) live in their features and are registered on `client` by the feature's `init`:
- **`features/games/announcementFlow.js`**: manual game-announcement wizard.
- **`features/theLongRest/submissionFlow.js`**: "The Long Rest" (character memorial) submission wizard.
- **`features/messaging/rss/flow.js`**: guided RSS feed setup.
- **`features/tickets/flow.js`**: ticket creation/lifecycle conversational steps.
- **`features/directLine/flow.js`**: direct line conversation steps.

### 4.4 Adding or changing a command
1. Put its `SlashCommandBuilder` in the feature's `definitions.js`, and (if it is a new command) list it in the `REGISTRATION_ORDER` table of `deploy-commands.js`. The order is written out because it interleaves features and a test pins it.
2. Add its `/help` text in the feature's `help.js`.
3. Add its route to the feature's `manifest.js` with a `policy` (and `denied` text if it should differ from the default).
4. Run `npm run verify`. If the change to commands, help or routes is intended, run `npm run snapshots:update` and review the diff of `tests/snapshots/` with the code change.
5. Run `node deploy-commands.js` to register the new payload with Discord.
   `deploy-commands.js` starts the description of every restricted command or subcommand with who it is for (`[Admin]`, `[Mod]`, `[GRV]`, `[CMD]`, `[DM]`), worked out from its policy in `core/audienceTags.js`: do not type the tag yourself. A description must be at most 100 characters **including** the tag, or the registration stops and says which one to shorten.

---

## 5. Command Reference

Commands are defined with `SlashCommandBuilder` in each feature's `definitions.js` (assembled by `deploy-commands.js`) and their logic lives in the owning feature's folder (`features/<name>/`, see §4.3). `<required>` / `[optional]` notation follows the convention documented in the bot's own `/help help` entry.

### 5.1 Player Commands

| Command | Description |
|---|---|
| `/ping` | Health check — replies "Pong!" |
| `/list_games [browsing] [n] [format_filter] [type_filter] [public]` | Browse upcoming announced games, with format (Online/In-Person/Play-by-Post) and type (One-Shot/Mini-Adventure/Campaign/Workshop) filters |
| `/get_players <game>` | List players signed up for a table (autocomplete game search) |
| `/game_info <uid> [public]` | Detailed info about a specific game |
| `/the_long_rest add/remove/setup/reindex` | Character memorial board — post, browse, or remove memorials. `add` needs the Adventurer role; `setup` and `reindex` need the Admins role in the control channel |

### 5.2 Server Admin Commands

| Command | Description |
|---|---|
| `/create_campaign <spectators_read_chat> <spectators_send_messages> <spectators_join_voice> [name] [use_stage] [dm]` | Creates a campaign role, category, text channel, and voice/stage channel in one step, with configurable spectator permissions. Rolls back on partial failure. |
| `/announce_game <game> [manual]` | Post a game announcement to the quest board, from existing game data or a manual entry flow |
| `/edit_game <game> <field>` | Edit a single field on a game record in Notion (autocomplete-driven field picker). Cover Art is set by sending an image or image link in chat, which is re-hosted at Notion |
| `/schedule_activation add/remove/view/set-reminder-time/set-activation-time/toggle-reminder/toggle-auto/status/run-now` | Manage the automated daily game-activation queue and its reminder/activation times (IST). `run-now [announce]` forces an immediate activation run; `announce: No` activates without the WhatsApp copy / quest-board post |
| `/rss add/remove/list` | Manage RSS feeds that auto-post new items to a channel |
| `/anon_msg add/rmv/edit` | Create, edit, or remove anonymous messages posted to a channel under a tracked key |
| `/ticket setup/config/reset_counter/type add/edit/remove/list` | Deploy and configure the support-ticket dashboard, including custom ticket types, categories, and log channels (Admins role; in the control channel, except `setup`, which works in any channel) |
| `/ticket raise <type> [reason] [identification] [details]` | *(Everyone)* Open a ticket. Creates it immediately if `reason` and `identification` are given, otherwise opens the creation form pre-filled with what was typed |
| `/ticket close [reason] [feedback]` | *(Anyone standing in the ticket's own channel; only the raiser, the ticket staff and the bot can see it)* Close the current ticket. Opens a pre-filled form if `reason` is blank. Closing posts a bottom-of-channel message with Resurrect / File buttons; the ticket's control message is pinned |
| `/archive <target>` | Lock and move a channel or category into the configured archive category |
| `/archive-config <category>` | Set the destination category used by `/archive` |
| `/channel_file file <target> <location> <private>` | *(CMD role)* Copy a channel and its threads into a thread, verify the copy, then delete the original once an admin approves in the control channel |
| `/channel_file protect add/remove/list` | *(Admins role)* Manage the manual list of channels `/channel_file` may never file |
| `/help <group> <family>` | Contextual, family-organized help browser |

### 5.3 League — Player Commands (`/league ...`)

**Character**
- `create` — register a character in the league (opens a creation modal)
- `profile [user]` — view your (or another player's) character profile
- `edit [name] [class] [species] [background] [charsheet]` — update character fields
- `setart <image>` — set character portrait art (max 8 MB, AI-art discouraged)
- `character status <character> <new_status>` — set Active/Passive/Retired

**Inventory & Economy**
- `inv` — view inventory
- `item [item] [id] [public]` — view a specific item's details
- `gold <player> <amount>` — transfer gold to another player
- `balance` — check gold, reputation, milestones
- `void item <id>` / `void gold <amount>` — voluntarily remove an item or gold from your own character

**Shop**
- `shop browse [rarity] [sort]`
- `shop buy <id>`
- `shop sell [item] [item_id]` — sell to the shop for half value
- `shop search <name>`
- `shop info <code>`

**Marketplace** (player-to-player, taxed)
- `marketplace browse [rarity] [sort]`
- `marketplace buy <id>`
- `marketplace list <item_id> <price>`
- `marketplace unlist <id>`

**Downtime**
- `downtime start <activity> [tier] [spell] [item] [quantity]`
- `downtime progress <id> <days>`
- `downtime list`
- `downtime buy-days` — spend 1 reputation for +10 downtime days
- `downtime activities` — browse all activities, tiers, costs, approval requirements

**Quest / Misc**
- `quest list` — list all league quests
- `log [player] [character] [quest_id]` — view a quest log
- `leaderboard [sort_by] [order] [class] [species] [status] [public]`
- `dashboard` — personal button dashboard (profile, quests, downtime, etc.)
- `starter-items <class> <background>` — get starting equipment

### 5.4 League DM Commands (`/leaguedm ...`)

- `quest link <game> [notes]` — link an announced game to the quest log, creating a quest ID
- `dashboard <quest_id>` — open the live reward dashboard for that quest: an interactive panel to add/remove players on the roster, queue gold/rep/milestone/item rewards, and submit the quest as complete or cancelled

> Everything else (roster management, rewards, completion) happens from the dashboard rather than separate subcommands. All DM-initiated grants and item creations queued from the dashboard enter a **pending approval queue** reviewed by League Admins (`/leagueadmin pending / approve / reject`).

### 5.5 League Admin Commands (`/leagueadmin ...`)

- `rep <user> <amount>` / `gold <user> <amount>` / `milestone <user> <amount>` — direct grants (bypass the DM approval queue; gold accepts negative values)
- `pending` — list all pending DM grant/action requests
- `approve <id>` / `reject <id> [reason] [line]` — approve or reject pending actions (comma-separated IDs supported; `line` rejects a single quest-report line)
- `clear <id>` — force-remove a stuck pending action without running its approve/reject logic
- `item create` / `item import` — same as DM versions, without a quest_id requirement
- `shop stock <code> <quantity> [price]` — stock/update a shop item from the catalogue
- `shop stockall [rarity]` — bulk-stock the whole catalogue (or one rarity) at default quantities
- `shop unstock <code>` — remove an item from the shop floor
- `shop restock <code>` — manually trigger a restock
- `catalogue sync` — refresh the item catalogue from the 5e source data (5etools-src), filtered by the allowed sourcebooks in `features/league/fiveEtools/sources.js`
- `catalogue sync-spells` — refresh the spell list used by scroll-scribing downtime
- `audit characters` — flag players with more than one Active character

---

## 6. Background Services

Started by each feature's `init` at boot, these run independently of any single interaction:

| Module | Responsibility |
|---|---|
| `features/games/cacheWatcher.js` | Watches/refreshes the in-memory games cache (`shared/data-access/cache.js`) |
| `shared/data-access/cacheAlert.js` | Alerts on cache staleness/failures |
| `features/games/registrationDefaults.js` | Fills in the default registration line and link on games that have none; `registrationConstants.js` holds the three texts |
| `features/games/activation/scheduler.js` | Drives the daily game-activation queue — reminders and activations at configurable IST times, based on `data/activationQueue.json` |
| `features/league/shop/restockScheduler.js` | Hourly scan that auto-restocks shop items per their configured cadence (`features/league/shop/floor.js`, `features/league/fiveEtools/catalogue.js`); also runs once ~30s after startup |
| `features/general/threadActivityReport.js` | Periodic thread-activity reporting; also triggers the Keep Alive refresh every 3 days |
| `features/general/keepAlive/job.js` | Keep Alive refresh job, permission checks, safety-net listeners |
| `features/general/trapChannel.js` | Honeypot channel: someone who posts in the designated trap channel is removed from the server, and an incident report with their recent messages is posted |
| `features/games/activation/deactivator.js` | Handles scheduled deactivation logic |
| `features/tickets/dashboardWatcher.js` | Keeps the ticket dashboard message in sync |

All scheduling that involves wall-clock time (`scheduler.js`) is computed in **Asia/Kolkata (IST)**, regardless of host server timezone.

---

## 7. Data Layer

### 7.1 Local JSON store
Persistent runtime state lives under `/data` as JSON files, generally read/written through `shared/data-access/jsonStore.js` (a small file-backed key/value helper) or dedicated store modules:

| File / Store module | Contents |
|---|---|
| `features/tickets/store.js` → `tickets.json`, `ticketCounters.json` | Open/closed tickets and per-type numbering |
| `ticketTypes.json` (via `features/tickets/ticketTypes.js`) | Runtime-editable ticket type definitions |
| `ticketGuildConfig.json` | Per-guild ticket category/log-channel config |
| `features/messaging/rss/store.js` → `rssFeeds.json` | Configured RSS feeds |
| `features/messaging/anon/store.js` → `anonMessages.json` | Anonymous messages by key |
| `features/games/activation/activationQueue.js` → `activationQueue.json` | Game activation queue + schedule settings |
| `features/league/shop/floor.js` → `shopFloor.json` | Current shop stock, prices, restock timers |
| `features/league/fiveEtools/catalogue.js` → `catalogue.json` | Cached 5e item catalogue, sourced from 5etools-src |
| `features/league/fiveEtools/spells.js` → `spells.json` | Cached spell list |
| `features/league/downtime/engine.js` → `downtimeBlueprints.json`, `downtimeQuotes.json`, `downtimeSequence.json` | Downtime activity definitions, running quotes, and the list of downtime IDs already issued |
| `core/channelMap.js` → `channelMap.json` | Channel mappings set with `/config` (they override `.env`; applied when the bot starts) |
| `features/league/pendingActions.js` → `pendingActions.json` | Generic pending-approval queue (rep/gold/milestone/item grants) |
| `features/league/quests/drafts.js` → `questRewardDrafts.json` | In-progress quest reward dashboards |
| `features/theLongRest/memorialIndex.js` → `memorialIndex.json` | The Long Rest memorial index |
| `priceOverrides.json` | Manual price overrides for catalogue items |
| `shared/archive/config.js` → `archiveConfig.json` | Destination category for `/archive` |
| `threadReport.json` | Thread-activity report state |
| `features/general/keepAlive/store.js` → `keepAliveThreads.json` | Threads registered with `/keep_alive` |
| `gameFields.json` | Field metadata for `/edit_game` autocomplete |
| `channels.js` | Central export of channel-ID env vars for reuse across modules |

### 7.2 Notion integration (`shared/notion/`, `features/league/notion/`)
The league character economy is authoritative in Notion, not local JSON:

- **Characters DB** — profile fields, class/species/background, status, art, gold, reputation, milestones (via `LEAGUE_CHARACTERS_DB_ID`)
- **Inventory DB** — item ownership, source, value (`LEAGUE_INVENTORY_DB_ID`)
- **Quest Log DB** — quest records, linked players, rewards (`LEAGUE_QUEST_LOG_DB_ID`)
- **Downtime DB** — active/completed downtime activities (`LEAGUE_DOWNTIME_DB_ID`)
- **Trades DB** — marketplace transaction history (`LEAGUE_TRADES_DB_ID`)
- **Guild Shop DB** / **Player Marketplace DB** — shop and marketplace listings

`features/league/notion/` exposes higher-level helpers used throughout the league feature, e.g. `getActiveCharacter`, `updateCharacterArt`, `updatePageProperty`, `getCharacterGold`, `adjustCharacterNumbersUnlocked`, `withTwoPageLocks` (optimistic-locking helper for concurrent page edits), `getCharactersByDiscordId`, `searchCharactersByName`, `queryLeaderboard`, `getCharacterQuestLog`, `getPageById`.

A second Notion client area (`DATABASE_ID`, `SEATBASE_ID`, `DATASOURCE_ID`, `SEATS_DATASOURCE_ID`) supports the game-scheduling side (announced games / table seats), separate from the league economy databases.

---

## 8. Key Subsystems in Detail

### 8.1 Ticketing (`/ticket`, `features/tickets/`, `shared/transcript/`)
- Config-driven: ticket **types** (label, emoji, channel slug/tag, category group, roles) are stored in `data/ticketTypes.json` and editable at runtime via `/ticket type add|edit|remove|list` — no redeploy needed for new ticket categories.
- Two category groups: `normal` and `grv`, each with its own creation category and transcript log channel.
- Opening a ticket creates a private channel named from the type's slug/tag plus a counter (e.g. `#grv-000-janedoe`); counters are per-type and resettable via `/ticket reset_counter`.
- On close, `shared/transcript/` generates and posts a transcript thread to the configured log channel. This module is the shared transcript engine: direct lines and `/channel_file` use it too. Attachments are reposted without a file-count cap, held in RAM per batch (no disk writes) and only staged through `temp/` when a single batch exceeds 32 MB.

### 8.2 Game Announcements & Activation (`announce_game`, `edit_game`, `schedule_activation`, `features/games/activation/scheduler.js`, `shared/data-access/cache.js`)
- Games are cached in memory (`cache.js`, refreshed on login and by `cacheWatcher.js`) for fast autocomplete across many commands (`get_players`, `game_info`, `edit_game`, `announce_game`, `schedule_activation`).
- The **activation queue** lets admins pre-queue games for a specific activation pass; `scheduler.js` sends a daily IST reminder and performs activation automatically if `toggle-auto` is enabled.
- `DEV_MODE=true` redirects scheduler/quest-board output to `BOT_DEBUGGING_CHANNEL_ID`.

### 8.3 League Economy (`features/league/command.js` + `features/league/grants/`, `features/league/shop/`, `features/league/downtime/command/`, `features/league/quests/command.js`, `features/league/void.js`)
- **Approval workflow:** DM-initiated rep/gold/milestone/item grants are staged in `data/pendingActions.json` and require League Admin approval (`/leagueadmin approve|reject|pending`) before they post to Notion — direct Admin grants skip this queue.
- **Shop vs. Marketplace:** the Shop is stocked/administered by League Admins from the catalogue (with auto-restock on a per-item cadence); the Marketplace is player-to-player, with a configurable tax (`MARKETPLACE_TAX_RATE` in `features/league/shop/constants.js`) deducted from seller proceeds.
- **Catalogue:** `/leagueadmin catalogue sync` pulls current D&D 2024 item data from **5etools-src** (`features/league/fiveEtools/catalogue.js`), filtered to the sourcebooks allow-listed in `features/league/fiveEtools/sources.js`; `sync-spells` does the same for spells (`features/league/fiveEtools/spells.js`) and refreshes the list used by the "Scribe a Spell Scroll" downtime activity. Adding a new sourcebook is a one-line change to the `SOURCES` list in `features/league/fiveEtools/sources.js`.
- **Downtime:** activities, tiers, and approval requirements are defined as blueprints (`data/downtimeBlueprints.json`, read by `features/league/downtime/engine.js`); starting one produces a running "quote," and progress is invested in days via `/league downtime progress`. Some activities (e.g. crafting, scroll-scribing) require picking a spell/item and quantity.
- **Void:** `/league void item|gold` lets a player voluntarily remove their own item or gold — useful for correcting mistakes without admin intervention.
- **Two-page locking** (`withTwoPageLocks`) guards operations that must atomically update two Notion pages (e.g. a gold transfer between two characters) — failures mid-transaction are reported with a specific failure `stage` for manual recovery, and rolled back where possible.

### 8.4 RSS Feeds (`/rss`, `features/messaging/rss/`: `command.js`, `fetcher.js`, `store.js`, `flow.js`)
- Feeds are polled and new items posted automatically to a configured channel (defaults to `FEEDS_CHANNEL_ID`).
- `features/messaging/rss/flow.js` provides a guided setup conversation as an alternative to filling out all `/rss add` options directly.

### 8.5 Anonymous Messaging (`/anon_msg`, `features/messaging/anon/`: `command.js`, `buttons.js`, `store.js`, `helper.js`)
- Each message is stored under a unique `key`, enabling later `edit`/`rmv` without needing the original message content.
- Supports both single-line (`content` option) and multi-line (`multiline` flag → paste-in-backticks flow) input.
- Attachments: one file via the `attachment` option, or up to 10 via the multiline reply. Files are downloaded to `temp/` under generic names, previewed, posted, then deleted (also on cancel, timeout, or after 10 minutes; stale `temp/anon_*` files are swept on each `/anon_msg add`). Shared logic lives in `features/messaging/anon/helper.js`. `edit` changes text only and leaves attachments untouched.

### 8.6 Archiving (`/archive`, `/archive-config`, `shared/archive/channel.js`, `shared/archive/config.js`)
- Moves a channel or category into a configured "archive" category and locks it read-only.
- Supports text, voice, stage, announcement, forum, and category channel types.

### 8.7 The Long Rest — Memorials (`the_long_rest`, `features/theLongRest/`: `command.js`, `submissionFlow.js`, `memorialIndex.js`, `memorialDrafts.js`)
- A dedicated system for posting character "memorials" (retirement/death write-ups) to a channel, with a searchable index that can be rebuilt via `/the_long_rest reindex` by rescanning the output channel.

### 8.8 Autocomplete
Many options across the bot use live autocomplete, implemented in dedicated autocomplete modules inside their features: games (`features/games/gameAutoComplete.js`), shop/catalogue items (`features/league/shop/catalogueAutocomplete.js`, `features/league/downtime/magicItemAutocomplete.js`), spells (`features/league/downtime/spellAutocomplete.js`), downtime activities (`features/league/downtime/autocomplete.js`).

### 8.9 Error Reporting (`shared/utilities/errorReporter.js`)
Centralized helper for reporting unexpected errors to an incident/debugging channel, used throughout commands and background services to surface failures (especially mid-transaction failures in gold transfers, shop purchases, and campaign creation) without crashing the process.

### 8.10 Channel Filing (`/channel_file`, `features/channelFile/`: `command.js`, `buttons.js`, `review.js` and `reviewMessages.js`, `guards.js`, `jobs.js` and the `filer/` engine)
- **Access:** `/channel_file file` and every review button/form need the `CMD_ROLE_ID` role (if unset, nobody passes); `protect` needs the Admin role. Slash-command visibility is not restricted — the runtime role check is authoritative.
- **Flow:** guards and warnings → confirm → freeze (permission snapshot saved to `data/channelFileJobs/` and posted to the control channel, channel made read-only) → file into a thread in `location`, 64 messages at a time → second check → review message in `GUILDMASTER_CTRL_CHANNEL_ID` → Proceed (type the channel name) or Abort.
- **Freezing is best effort.** The permission snapshot must be saved (otherwise the job fails), but if the channel cannot be made read-only, or some active threads cannot be locked, the filing carries on. The problem is recorded as a `freeze` snag and the review message shows a prominent "not fully frozen" warning, because anything posted while filing runs is not in the copy. Missing *Manage Permissions* on the target is a warning in the confirm step for the same reason.
- **What gets filed:** every message with embeds, stickers, attachments and embed images. The filed thread is named after the channel (a short job id is added only if that name is already taken); the filing date is in the thread header. Public child threads (active and archived) are inlined after the main chat between start/end markers. Private child threads each become their own private thread (non-invitable), with a generic placeholder in the main thread; their original members are written inside the new thread and listed to admins in the completion note. Without Manage Threads the bot cannot see archived/private threads — a warning is shown.
- **Batches:** messages are read and posted 64 at a time. After each batch (its text and its attachments) the bot reads those posts back from the filed thread and compares them (content hash, file names and sizes). A mismatch is re-read a couple of times, then the filing fails and reverts rather than continuing with a gap. Nothing is deleted while this happens.
- **Two checks:** (1) *filed copy* — the batch read-backs above (a full re-read of the whole filed copy happens on **Re-run checks**); (2) *source re-scan* — the frozen source and its thread list are scanned again. Any mismatch becomes a *snag*, shown ephemerally via **Display errors**. Messages deleted mid-run, dead/expired links and oversized files are snags; new messages posted during the freeze are noted but not filed.
- **Review buttons:** CMD role only, and they never expire — the job sits in review (state on disk, survives restarts) until someone presses Proceed or Abort; a 72-hour reminder pings the CMD role. The moment Proceed, Abort or Re-run checks is accepted the buttons are removed from the review message; they come back if nothing was deleted (wrong name, channel now protected, Discord refused the delete, re-check finished).
- **Never auto-deletes:** the delete code path must pass `assertDeletable` (phase, verified flag, approver, snapshot and an intact job file). Protection is re-checked at Proceed. Any failure before review triggers a hard revert (unfreeze, restore exact permissions, filed threads renamed `aborted · …`).
- **Protection:** the manual list (`data/channelFileProtected.json`, managed with `/channel_file protect add|remove|list`) **starts empty** and is the only thing that protects a channel, apart from two things that are always protected because the filing cannot work without them: the control channel (`GUILDMASTER_CTRL_CHANNEL_ID`, and threads inside it) and the destination channel of the current filing. Admins should add whatever else they care about (ticket, direct line, RSS and dashboard channels, Keep Alive threads, …). Discord's own special channels (rules, community updates, safety alerts, system, AFK) only produce a warning, since Discord may refuse to delete them. Manual protection is not inherited by threads.
- **Raspberry Pi / SD card:** messages are rendered one batch at a time and only IDs are kept; attachment batches live in RAM; job state is written only at phase changes, the message inventory once per filing (`<id>.manifest.json`). A restart during filing reverts the job (re-run the command); a restart during review (or during *Re-run checks*) changes nothing.
- Shared engine: `shared/transcript/` (also used by tickets and direct lines). Tests: `node test/channelFileFoundation.js`, `node test/channelFileFlow.test.js`.

---

## 9. Setup & Running

### Install
```bash
npm install
cp .env.example .env
# fill in .env with your bot token, IDs, and Notion credentials
```

### Register slash commands
Slash commands must be (re-)registered any time a command definition in `deploy-commands.js` changes:
```bash
node deploy-commands.js
```
This registers commands to a **single guild** (`GUILD_ID`) via `Routes.applicationGuildCommands`, so changes apply near-instantly (guild commands update immediately, unlike global commands which can take up to an hour).

### Run the bot
```bash
node index.js
```

### Checks
```bash
npm run verify     # lint, type check, then all tests
```
`npm run lint`, `npm run typecheck` and `npm test` run the three stages separately. The tests are offline: they never reach Discord or Notion and never write to `data/`. `tests/README.md` lists what each test guards and how to update the snapshots after an intended change.

### Diagnostics
- `scripts/diagnosePermissions.js` — checks the bot's effective permissions in configured channels/categories.
- `scripts/testChannelCreate.js` — sanity-checks channel-creation logic (used by `/create_campaign`, `/archive`, ticketing).
- `test/` holds local, git-ignored dev scripts (category resolution, date-edit roundtrips, permission checks, catalogue scans). They are not part of `npm test`.

### Required Discord bot intents
Configured in `client.js`: `Guilds`, `GuildMessages`, `MessageContent`, `GuildMembers`. Ensure **Server Members Intent** and **Message Content Intent** are enabled for the bot application in the Discord Developer Portal, or the bot will fail to receive the data these features depend on.

---

## 10. Notes for Maintainers

- **Config-over-code:** Ticket types and several other subsystems intentionally avoid hardcoded per-type branches in favor of JSON-configured definitions — prefer adding entries to `data/*.json` (via the relevant slash command) over hand-editing code where a runtime command exists.
- **Approval-queue pattern:** Any economy-affecting action initiated by a DM (as opposed to an Admin) is expected to route through `features/league/pendingActions.js` for admin sign-off. When adding new DM-facing grant/item commands, follow the existing pattern in `features/league/grants/` rather than writing directly to Notion.
- **IST-based scheduling:** Any new time-based feature should follow the pattern of `features/games/activation/scheduler.js` of converting to `Asia/Kolkata` explicitly rather than relying on host timezone.
- **Two-page Notion locking:** any operation that must update two Notion pages together (transfers, trades) should use `withTwoPageLocks` to avoid partial-write races, and should report a `stage` on failure so admins can manually reconcile.
- **Every route declares a policy.** A new button, modal, select or command route must name its access policy in the feature's `manifest.js`; the bot refuses to start otherwise. Prefer a named policy in `shared/auth/policies.js` over a check inside the handler.
- **`.gitignore`** excludes `node_modules/`, `*.log`, `.env`, `token.txt`, `url.txt`, `temp/`, `test/`, `scripts/*` (except `scripts/art-thread.js`) and `data/*` (except `channels.js`, `downtimeBlueprints.json`, `downtimeQuotes.json` and `gameFields.json`). The runtime state in `data/` is therefore not in git: back it up separately.
