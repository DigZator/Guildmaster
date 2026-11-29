// ─── Imports ───
const auth = require('../shared/auth');
const { findCustomIdRoute } = require('./registry');

// ─── Constants ───

// Text shown to someone who fails a policy when the route sets no `denied` of its own
const DEFAULT_DENIED = '❌ You do not have permission to use this command.';
const { EPHEMERAL } = require('../shared/utilities/ephemeral');

// ─── Reply helper ───

// Sends a private reply or follow-up depending on the interaction state, and returns the send promise or null.
const respondTo = (interaction, content, { followUpWhenAnswered }) => {
    // A second reply() would throw, so an already-answered interaction needs a follow-up instead
    const answered = interaction.replied || interaction.deferred;
    // Kinds that can't follow up stay silent once answered
    if (answered && !followUpWhenAnswered) return null;
    return answered ? interaction.followUp({ content, flags: EPHEMERAL }) : interaction.reply({ content, flags: EPHEMERAL });
};

// ─── Kind table ───

// Everything that differs between the four old routers, in one table.
const kinds = {
    command: {
        label: 'commandHandler',                                                   // name used in log prefixes
        errorLog: (error) => console.error('Error handling interaction:', error),   // logged before the expired check
        expiredId: (i) => i.commandName,                                            // id shown in the expired warning
        errorText: 'There was an error while executing this command!',              // reply sent after a failure
        followUpWhenAnswered: true,                                                 // may follow up if already answered
        // Unmatched commands are ignored without a log
        unhandled: () => {},                                                        // runs when no route matches
    },
    button: {
        label: 'buttonHandler',
        errorLog: (error, i) => console.error(`[buttonHandler] Error handling button ${i.customId}:`, error),
        expiredId: (i) => i.customId,
        errorText: 'Something went wrong.',
        followUpWhenAnswered: true,
        unhandled: (i) => console.warn(`Unhandled button: ${i.customId}`),
        expiredFirst: true,                                                         // true: run the expired check before logging
    },
    modal: {
        label: 'modalHandler',
        errorLog: (error) => console.error('Error handling modal:', error),
        expiredId: (i) => i.customId,
        errorText: 'There was an error processing your submission!',
        // Modals don't follow up, so a late error reply is dropped
        followUpWhenAnswered: false,
        // Unlike other kinds, an unmatched modal tells the user, since a silent form feels broken
        unhandled: async (i) => {
            console.warn(`[modalHandler] Unhandled modal submission: ${i.customId}`);
            if (!i.replied && !i.deferred) await i.reply({ content: '❌ This form isn\'t wired up yet.', flags: EPHEMERAL });
        },
        expiredFirst: true,
    },
    select: {
        label: 'selectHandler',
        errorLog: (error) => console.error('Error handling select menu:', error),
        expiredId: (i) => i.customId,
        errorText: 'Something went wrong.',
        followUpWhenAnswered: true,
        unhandled: () => {},
        expiredFirst: true,
    },
};
// User selects behave exactly like string selects, so they share one entry
kinds.userSelect = kinds.select;

// ─── Interaction kind ───

// Maps an interaction to its kind name and returns it, or null for unsupported types.
function kindOf(interaction) {
    if (interaction.isChatInputCommand?.()) return 'command';
    if (interaction.isButton?.()) return 'button';
    if (interaction.isModalSubmit?.()) return 'modal';
    // User selects are checked before string selects so each lands on its own route table
    if (interaction.isUserSelectMenu?.()) return 'userSelect';
    if (interaction.isStringSelectMenu?.()) return 'select';
    return null;
}

// ─── Router ───

// `only` lists the kinds this router handles ('command' also covers autocomplete). While the old routers are
// being retired one kind at a time, the others keep handling their own; omit it to handle everything.
// Builds a router over a registry and returns { handle, install }.
function createRouter(registry, { can = auth.can, only = null } = {}) {
    // A Set gives fast lookups; null means every kind is handled
    const enabled = only ? new Set(only) : null;
    // Returns true when this router is responsible for the given kind.
    const handles = (kindName) => !enabled || enabled.has(kindName);

    // Replies with the route's denial text (or the default) and returns nothing.
    async function deny(interaction, kindName, spec) {
        await respondTo(interaction, spec.denied ?? DEFAULT_DENIED, { followUpWhenAnswered: kinds[kindName].followUpWhenAnswered });
    }

    // Runs `run`, with the error handling of the given kind. Returns nothing.
    async function guarded(interaction, kindName, run) {
        const kind = kinds[kindName];
        try {
            await run();
        } catch (error) {
            // Some kinds log first, others only after ruling out an expired interaction
            if (!kind.expiredFirst) kind.errorLog(error, interaction);
            // Code 10062 means the interaction timed out, so no reply is possible
            if (error.code === 10062) {
                console.warn(`[${kind.label}] Interaction expired before we could respond: ${kind.expiredId(interaction)}`);
                return;
            }
            if (kind.expiredFirst) kind.errorLog(error, interaction);
            // The error reply is itself guarded so a failed reply can't throw out of the listener
            try {
                await respondTo(interaction, kind.errorText, { followUpWhenAnswered: kind.followUpWhenAnswered });
            } catch (replyError) {
                console.warn(`[${kind.label}] Fallback reply also failed:`, replyError.message);
            }
        }
    }

    // Finds a command and returns { cmd, policy, denied }, or null if it isn't registered.
    function commandSpec(interaction) {
        const cmd = registry.commands.get(interaction.commandName);
        if (!cmd) return null;
        // `false` stops discord.js from throwing when there is no group or subcommand
        const group = interaction.options?.getSubcommandGroup?.(false);
        const sub = interaction.options?.getSubcommand?.(false);
        // Group and subcommand join with a space, matching the keys in the manifest
        const key = sub ? (group ? `${group} ${sub}` : sub) : null;
        const override = key && cmd.subcommands?.[key];
        // A subcommand's own policy and denial text win over the command's
        return { cmd, policy: override?.policy ?? cmd.policy, denied: override?.denied ?? cmd.denied };
    }

    // Runs the first matching autocomplete entry if the policy allows it, returning nothing.
    async function handleAutocomplete(interaction, client) {
        const cmd = registry.commands.get(interaction.commandName);
        // `when` lets several entries share a command and pick by the focused option
        const entry = cmd?.autocomplete?.find(e => !e.when || e.when(interaction));
        if (!entry) return;
        // Denied users get an empty list, since autocomplete can't show an error message
        if (!can(entry.policy, interaction)) { await interaction.respond([]); return; }
        await entry.handle(interaction, client);   // like today, errors are left to the process-level handler
    }

    // Checks the policy and runs a slash command inside the error guard, returning nothing.
    async function handleCommand(interaction, client) {
        // Commands are guild-only, so DMs are ignored
        if (!interaction.guild) return;
        const found = commandSpec(interaction);
        if (!found) return;
        await guarded(interaction, 'command', async () => {
            if (!can(found.policy, interaction)) return deny(interaction, 'command', found);
            await found.cmd.handler(interaction, client);
        });
    }

    // Routes a button, modal or select by customId and returns nothing.
    async function handleCustomId(interaction, client, kindName) {
        const spec = findCustomIdRoute(registry, kindName, interaction.customId);
        // No match still goes through the guard so the kind's unhandled behavior can't throw out
        if (!spec) return guarded(interaction, kindName, () => kinds[kindName].unhandled(interaction));
        await guarded(interaction, kindName, async () => {
            if (!can(spec.policy, interaction)) return deny(interaction, kindName, spec);
            const result = await spec.handler(interaction, client);
            // A handler returning false means "not mine", so it falls to the unhandled path
            if (spec.falseMeansUnhandled && result === false) await kinds[kindName].unhandled(interaction);
        });
    }

    // Dispatches one interaction to the right handler and returns nothing.
    async function handle(interaction, client) {
        // Autocomplete belongs to the command kind, so `only` gates it the same way
        if (interaction.isAutocomplete?.()) return handles('command') ? handleAutocomplete(interaction, client) : undefined;
        const kindName = kindOf(interaction);
        // Kinds owned by the old routers are left alone during the migration
        if (!kindName || !handles(kindName)) return;
        if (kindName === 'command') return handleCommand(interaction, client);
        return handleCustomId(interaction, client, kindName);
    }

    // The single listener, installed by core/boot.js.
    function install(client) {
        // One listener for every interaction keeps routing in a single place
        client.on('interactionCreate', (interaction) => handle(interaction, client));
    }

    return { handle, install };
}

// ─── Exports ───
module.exports = { createRouter, DEFAULT_DENIED };