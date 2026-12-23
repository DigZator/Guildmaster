// ─── Audience tags ──────────────────────────────────────────────────────────
// Marks, in Discord's command list, who a command is for. The tag is worked out from the command's own policy when the
// commands are registered (deploy-commands.js), so it can never disagree with what the router enforces:
//   [Admin] the Admins role (any of its variants: role, control channel, league channel, Discord Administrator)
//   [Mod]   the Admins role or the Clerk of Mortal Affairs (The Long Rest moderators)
//   [GRV]    the Grievance role          [CMD] the CMD role          [DM] the DM role
// Commands for everyone, for Adventurers and for League Players carry no tag. A subcommand is tagged only when its own
// rule differs from its command's (for example /ticket setup, or /channel_file file).

const MAX_DESCRIPTION = 100;   // Discord's limit for a command or option description

// Maps each policy name used by the router to the tag shown in the command list
const TAG_OF_POLICY = {
    admin: '[Admin]', admin_ctrl: '[Admin]', league_legacy: '[Admin]',
    admin_or_discord_admin: '[Admin]', admin_ctrl_or_discord_admin: '[Admin]',
    tlr_mod: '[Mod]', grv: '[GRV]', cmd: '[CMD]', dm: '[DM]',
};

// The tag for one command or subcommand rule ({ policy, gate }), or null.
function tagFor(spec) {
    // No rule means nothing to tag
    if (!spec) return null;
 
    // Open commands are untagged, except /leaguedm which checks the DM role inside its handlers
    if (spec.policy === 'open') return spec.gate === 'own: DM role' ? '[DM]' : null;
 
    // Otherwise look the policy up, falling back to no tag for unknown or everyone-level policies
    return TAG_OF_POLICY[spec.policy] ?? null;
}

// Prepends `tag` to `description`, failing loudly if the result would exceed Discord's length limit
function tagged(description, tag) {
    // Already tagged, so return unchanged to keep the function safe to apply twice
    if (description.startsWith(`${tag} `)) return description;
    const text = `${tag} ${description}`;
    
    // Never cut a description silently: shorten the definition instead (deploy-commands.js stops here until someone does).
    if (text.length > MAX_DESCRIPTION) throw new Error(`audience tags: "${description}" is ${text.length - MAX_DESCRIPTION} character(s) too long to carry ${tag} (Discord allows ${MAX_DESCRIPTION})`);
    return text;
}

// The option (subcommand) of a command JSON for an override key: "sub" or "group sub".
// Needed because subcommands can be nested one level deep inside a subcommand group
function findSubcommand(json, key) {
    // Split "group sub" into the path segments to walk down
    const parts = key.split(' ');
    let options = json.options ?? [];
    for (let i = 0; i < parts.length; i++) {
        // Match only subcommands and groups, ignoring plain options such as strings or users
        const node = options.find(o => o.name === parts[i] && (o.type === 1 || o.type === 2));
        
        // Path does not exist in this command's definition
        if (!node) return null;
        
        // Last segment reached, so this is the target subcommand
        if (i === parts.length - 1) return node;
        
        // Otherwise descend into the group's children for the next segment
        options = node.options ?? [];
    }
    return null;
}

// Prepends audience tags to command and subcommand descriptions before registration without mutating input.
// commandJsons: command JSON payloads. registryCommands: Map of command name -> { policy, gate, subcommands }.
function applyAudienceTags(commandJsons, registryCommands) {
    return commandJsons.map((json) => {
        // Look up the command's access rule, and fail if a registered command has no route
        const spec = registryCommands.get(json.name);
        if (!spec) throw new Error(`audience tags: the command "${json.name}" is registered with Discord but has no route in the manifests`);

        // Deep copy so tagging never mutates the caller's payload
        const copy = JSON.parse(JSON.stringify(json));

        // Tag the command itself from its own policy
        const top = tagFor(spec);
        if (top) copy.description = tagged(copy.description, top);

        // Tag subcommands whose rule overrides the command's rule
        for (const [key, override] of Object.entries(spec.subcommands ?? {})) {
            const tag = tagFor(override);

            // Skip untagged overrides and ones that match the command's tag, since repeating it adds nothing
            if (!tag || tag === top) continue;

            // Find the matching subcommand in the payload, and fail if the manifest names one that does not exist
            const node = findSubcommand(copy, key);
            if (!node) throw new Error(`audience tags: "${json.name} ${key}" has its own rule in the manifests but no definition`);
            node.description = tagged(node.description, tag);
        }
        return copy;
    });
}

module.exports = { applyAudienceTags, tagFor, MAX_DESCRIPTION };