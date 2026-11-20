// The one Notion client for the whole bot (games, seats, players and the whole league database layer).
// Built once, from the token, with no other options, exactly as each of the three separate clients was before.
const { Client } = require('@notionhq/client');

module.exports = new Client({ auth: process.env.NOTION_TOKEN });
