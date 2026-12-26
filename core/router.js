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
    const answered = interaction.replied || interaction.deferred;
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
        followUpWhenAnswered: false,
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

kinds.userSelect = kinds.select;

// ─── Interaction kind ───

// Maps an interaction to its kind name and returns it, or null for unsupported types.
function kindOf(interaction) {
    if (interaction.isChatInputCommand?.()) return 'command';
    if (interaction.isButton?.()) return 'button';
    if (interaction.isModalSubmit?.()) return 'modal';
    if (interaction.isUserSelectMenu?.()) return 'userSelect';
    if (interaction.isStringSelectMenu?.()) return 'select';
    return null;
}

// ─── Router ───

// Builds a router over a registry and returns { handle, install }.
function createRouter(registry, { can = auth.can, only = null } = {}) {
    const enabled = only ? new Set(only) : null;
    const handles = (kindName) => !enabled || enabled.has(kindName);

    async function deny(interaction, kindName, spec) {
        await respondTo(interaction, spec.denied ?? DEFAULT_DENIED, { followUpWhenAnswered: kinds[kindName].followUpWhenAnswered });
    }

    // Runs `run`, with the error handling of the given kind. Returns nothing.
    async function guarded(interaction, kindName, run) {
        const kind = kinds[kindName];
        try {
            await run();
        } catch (error) {
            if (!kind.expiredFirst) kind.errorLog(error, interaction);
            if (error.code === 10062) {
                console.warn(`[${kind.label}] Interaction expired before we could respond: ${kind.expiredId(interaction)}`);
                return;
            }
            if (kind.expiredFirst) kind.errorLog(error, interaction);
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
        const group = interaction.options?.getSubcommandGroup?.(false);
        const sub = interaction.options?.getSubcommand?.(false);
        const key = sub ? (group ? `${group} ${sub}` : sub) : null;
        const override = key && cmd.subcommands?.[key];
        return { cmd, policy: override?.policy ?? cmd.policy, denied: override?.denied ?? cmd.denied };
    }

    // Runs the first matching autocomplete entry if the policy allows it, returning nothing.
    async function handleAutocomplete(interaction, client) {
        const cmd = registry.commands.get(interaction.commandName);
        const entry = cmd?.autocomplete?.find(e => !e.when || e.when(interaction));
        if (!entry) return;
        if (!can(entry.policy, interaction)) { await interaction.respond([]); return; }
        const startedAt = Date.now();
        try {
            await entry.handle(interaction, client);
            const took = Date.now() - startedAt;
            if (took > 1000) console.warn(`[autocomplete] /${interaction.commandName} took ${took} ms`);
        } catch (error) {
            console.error(`[autocomplete] /${interaction.commandName} failed:`, error.message);
        }
    }

    // Checks the policy and runs a slash command inside the error guard, returning nothing.
    async function handleCommand(interaction, client) {
        if (!interaction.guild) return;
        const found = commandSpec(interaction);
        if (!found) return;
        await guarded(interaction, 'command', async () => {
            if (!can(found.policy, interaction)) return deny(interaction, 'command', found);
            await found.cmd.handler(interaction, client);
        });
    }

    async function handleCustomId(interaction, client, kindName) {
        const spec = findCustomIdRoute(registry, kindName, interaction.customId);
        if (!spec) return guarded(interaction, kindName, () => kinds[kindName].unhandled(interaction));
        await guarded(interaction, kindName, async () => {
            if (!can(spec.policy, interaction)) return deny(interaction, kindName, spec);
            const result = await spec.handler(interaction, client);
            if (spec.falseMeansUnhandled && result === false) await kinds[kindName].unhandled(interaction);
        });
    }

    async function handle(interaction, client) {
        if (interaction.isAutocomplete?.()) return handles('command') ? handleAutocomplete(interaction, client) : undefined;
        const kindName = kindOf(interaction);
        if (!kindName || !handles(kindName)) return;
        if (kindName === 'command') return handleCommand(interaction, client);
        return handleCustomId(interaction, client, kindName);
    }

    function install(client) {
        client.on('interactionCreate', (interaction) => handle(interaction, client));
    }

    return { handle, install };
}

// ─── Exports ───
module.exports = { createRouter, DEFAULT_DENIED };
