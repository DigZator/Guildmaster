const { Client } = require('@notionhq/client');
const { createThrottle } = require('./throttle');
const { createNotionFetch } = require('./safeFetch');

const throttle = createThrottle();

module.exports = new Client({ auth: process.env.NOTION_TOKEN, fetch: createNotionFetch({ throttle }) });