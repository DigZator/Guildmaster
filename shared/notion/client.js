// The one Notion client for the whole bot (games, seats, players and the whole league database layer).
// Built once, from the token. Every request goes through shared/notion/safeFetch.js: a queue that keeps the bot under
// Notion's rate limit (3 requests a second on average) and retries only what cannot apply a write twice.
// The client's own timeout (60 s) and its own retries of rate limits (2) are left as they were.
const { Client } = require('@notionhq/client');
const { createThrottle } = require('./throttle');
const { createNotionFetch } = require('./safeFetch');

const throttle = createThrottle();   // the defaults in throttle.js: 3 a second on average, a burst of 3, refuse past 20 s of queue

module.exports = new Client({ auth: process.env.NOTION_TOKEN, fetch: createNotionFetch({ throttle }) });
