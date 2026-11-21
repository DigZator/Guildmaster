// Child process: replaces the Notion SDK's Client with a recorder, loads every module that talks to Notion, and prints
// how many clients were built and with which options. Offline; explicit exit because some modules start background work.
const path = require('node:path');
require('./env');
const root = path.resolve(__dirname, '..', '..');

const built = [];
class FakeClient { constructor(opts) { built.push(Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, typeof v === 'function' ? 'function' : v]))); this.dataSources = {}; this.pages = {}; this.blocks = {}; this.databases = {}; } }
const sdk = require.resolve('@notionhq/client', { paths: [root] });
require.cache[sdk] = { id: sdk, filename: sdk, loaded: true, exports: { Client: FakeClient } };

const failed = [];
for (const rel of process.argv.slice(2)) { try { require(path.join(root, rel)); } catch (e) { failed.push(`${rel}: ${e.message}`); } }
console.log(JSON.stringify({ built, failed }));
process.exit(0);
