const { REST, Routes } = require('discord.js');
require('dotenv').config();
const { createRegistry } = require('./core/registry');
const { applyAudienceTags } = require('./core/audienceTags');

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;

if (!token || !clientId || !guildId) {
    throw new Error('Missing environment variables');
}

// Import command definations from features
const features = {
    general: require('./features/general'),
    games: require('./features/games'),
    theLongRest: require('./features/theLongRest'),
    tickets: require('./features/tickets'),
    directLine: require('./features/directLine'),
    messaging: require('./features/messaging'),
    league: require('./features/league'),
    archive: require('./features/archive'),
    config: require('./features/config'),
    channelFile: require('./features/channelFile'),
    verification: require('./features/verification'),
};

const REGISTRATION_ORDER = [
    ['general', 'ping'],
    ['general', 'keep_alive'],
    ['games', 'create_campaign'],
    ['theLongRest'],
    ['games', 'announce_game'],
    ['tickets'],
    ['directLine'],
    ['games', 'list_games'],
    ['games', 'get_players'],
    ['games', 'manipulate_table'],
    ['games', 'game_info'],
    ['messaging'],
    ['games', 'schedule_activation'],
    ['general', 'help'],
    ['games', 'edit_game'],
    ['league'],
    ['archive'],
    ['config'],
    ['channelFile'],
    ['verification'],
];

const built = REGISTRATION_ORDER.flatMap(([feature, name]) => {
    const { definitions } = features[feature];
    // if feature is stand-alone
    if (!name) return [...definitions];
    // if feature not found
    if (!definitions[name]) throw new Error(`Feature "${feature}" has no command definition "${name}"`);
    return [definitions[name]];
}).map(cmd => cmd.toJSON());

// Apply audience Tags like [cmd], [admin]
const commands = applyAudienceTags(built, createRegistry(require('./features')).commands);

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
    try {
        console.log('Refreshing application (/) commands...');
        await rest.put(
            Routes.applicationGuildCommands(clientId, guildId),
            { body: commands }
        );
        console.log('Commands successfully registered.');
    } catch (error) {
        console.error('Failed to register commands:', JSON.stringify(error?.rawError ?? error, null, 2));
    }
})();
