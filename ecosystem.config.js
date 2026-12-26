const BOT = 'guildmaster';

module.exports = {
    apps: [{
        name: BOT,
        script: 'index.js',
        cwd: __dirname,
        exp_backoff_restart_delay: 100,
        kill_timeout: 12000,
    }, {
        name: `${BOT}-monitor`,
        script: 'scripts/monitor.js',
        cwd: __dirname,
        env: { BOT_PM2_NAME: BOT },
        exp_backoff_restart_delay: 100,
    }],
};
