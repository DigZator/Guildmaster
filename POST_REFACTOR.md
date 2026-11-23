# Post-refactor issues

Problems found during the refactor that are deliberately **not** fixed inside it (the refactor keeps behavior
identical). Each one needs a decision, then its own change after the swap.

## 1. Autocomplete suggestions were not permission-checked (fixed: plan item 16, batch 56)

**What was wrong.** Nothing sets default member permissions on any slash command, so every member sees every
command, and the autocomplete of the admin commands answered everyone: all games (including unreleased ones), the
activation queue, anonymous-message keys, ticket types, quests and the item catalogue.

**What was done.** Every autocomplete entry now carries the policy of the command it belongs to, and a member who
fails it is offered nothing (the router answers an empty list):

| Autocomplete of | Offered to |
|---|---|
| `/announce_game`, `/get_players`, `/manipulate_table`, `/edit_game` | the Admins role |
| `/schedule_activation`, `/anon_msg`, `/ticket` admin subcommands | the Admins role in the control channel |
| `/leagueadmin` | the league admin rule (`league_legacy`) |
| `/leaguedm` | the DM role (the new `dm` policy; the Admins role alone is not enough, as in the handlers) |
| `/ticket raise` | everyone |
| `/game_info` | everyone, but the picker offers each person what `/list_games` shows them: released games to all, and the Admins role also sees the unreleased ones marked `[HIDDEN]` |
| `/help` | everyone (documentation) |
| `/league` | League Players or the Admins role (the `league_player` policy, plan item 14) |

`tests/autocompletePolicies.test.js` lists every autocomplete entry and its reason, so a new admin command cannot
ship with an open picker by accident; `tests/autocomplete.test.js` drives every route as four kinds of member.

**Decided, not changed.** `/league log` lets any player view any other player's quest log (by character or by
quest ID); that is a feature, so its character search stays as it is. Hiding admin commands in Discord with default
member permissions was rejected: the admin role is the bot's own, not a Discord permission, so it would hide nothing
reliably.

**Known quirk, left alone.** The game picker sorts by subtracting ISO date strings, which gives `NaN`, so its
"newest first" sort does not reorder anything (the list keeps the order Notion returned).

## 2. Smaller items noted along the way
- Unify the "no permission" wording per route (kept as-is during the refactor so users see no change).
- `tests/helpers/routePermsCli.js` and `tests/helpers/manifestsCli.js` carry similar offline guards; they could
  share one helper (left alone so the route snapshot cannot be disturbed).
