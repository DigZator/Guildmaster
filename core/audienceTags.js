// Marks, in Discord's command list, who a command is for. The tag is worked out from the command's own policy when the
// commands are registered (deploy-commands.js), so it can never disagree with what the router enforces:
//   [Admin] the Admins role (any of its variants: role, control channel, league channel, Discord Administrator)
//   [Mod]   the Admins role or the Clerk of Mortal Affairs (The Long Rest moderators)
//   [HR]    the HR role          [CMD] the CMD role          [DM] the DM role
// Commands for everyone, for Adventurers and for League Players carry no tag. A subcommand is tagged only when its own
// rule differs from its command's (for example /ticket setup, or /channel_file file).
const MAX_DESCRIPTION = 100;   // Discord's limit for a command or option description

const TAG_OF_POLICY = {
    admin: '[Admin]', admin_ctrl: '[Admin]', bot_legacy: '[Admin]', league_legacy: '[Admin]',
    admin_or_discord_admin: '[Admin]', admin_ctrl_or_discord_admin: '[Admin]',
    tlr_mod: '[Mod]', hr: '[HR]', cmd: '[CMD]', dm: '[DM]',
};

// The tag for one command or subcommand rule ({ policy, gate }), or null.
function tagFor(spec) {
    if (!spec) return null;
    if (spec.policy === 'open') return spec.gate === 'own: DM role' ? '[DM]' : null;   // /leaguedm checks the DM role inside its handlers
    return TAG_OF_POLICY[spec.policy] ?? null;
}

function tagged(description, tag) {
    if (description.startsWith(`${tag} `)) return description;
    const text = `${tag} ${description}`;
    // Never cut a description silently: shorten the definition instead (deploy-commands.js stops here until someone does).
    if (text.length > MAX_DESCRIPTION) throw new Error(`audience tags: "${description}" is ${text.length - MAX_DESCRIPTION} character(s) too long to carry ${tag} (Discord allows ${MAX_DESCRIPTION})`);
    return text;
}

// The option (subcommand) of a command JSON for an override key: "sub" or "group sub".
function findSubcommand(json, key) {
    const parts = key.split(' ');
    let options = json.options ?? [];
    for (let i = 0; i < parts.length; i++) {
        const node = options.find(o => o.name === parts[i] && (o.type === 1 || o.type === 2));
        if (!node) return null;
        if (i === parts.length - 1) return node;
        options = node.options ?? [];
    }
    return null;
}

// commandJsons: the registered payload (cmd.toJSON() of each command). registryCommands: the registry's Map of command
// name -> { policy, gate, subcommands }. Returns a new payload; the input is not changed.
function applyAudienceTags(commandJsons, registryCommands) {
    return commandJsons.map((json) => {
        const spec = registryCommands.get(json.name);
        if (!spec) throw new Error(`audience tags: the command "${json.name}" is registered with Discord but has no route in the manifests`);
        const copy = JSON.parse(JSON.stringify(json));
        const top = tagFor(spec);
        if (top) copy.description = tagged(copy.description, top);
        for (const [key, override] of Object.entries(spec.subcommands ?? {})) {
            const tag = tagFor(override);
            if (!tag || tag === top) continue;
            const node = findSubcommand(copy, key);
            if (!node) throw new Error(`audience tags: "${json.name} ${key}" has its own rule in the manifests but no definition`);
            node.description = tagged(node.description, tag);
        }
        return copy;
    });
}

module.exports = { applyAudienceTags, tagFor, MAX_DESCRIPTION };
