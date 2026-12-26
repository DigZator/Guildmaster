const { statePath } = require('../../../shared/data-access/paths');
const { createJsonStore } = require('../../../shared/data-access/jsonStore');

const store = createJsonStore(statePath('rssFeeds.json'), []);

function getFeeds() {
    return store.load();
}

function saveFeeds(feeds) {
    store.save(feeds);
}

function addFeed({ url, name, channelId }) {
    const feeds = getFeeds();
    if (feeds.find(f => f.url === url)) return { error: 'Feed already exists.' };
    feeds.push({ url, name, channelId, lastPostTitle: null, lastPostUnix: Math.floor(Date.now() / 1000) });
    saveFeeds(feeds);
    return { success: true };
}

function removeFeed(query) {
    const feeds = getFeeds();
    const index = feeds.findIndex(f => f.url === query || f.name.toLowerCase() === query.toLowerCase());
    if (index === -1) return { error: 'Feed not found.' };
    const [removed] = feeds.splice(index, 1);
    saveFeeds(feeds);
    return { success: true, removed };
}

function updateFeed(url, { lastPostTitle, lastPostUnix, postedLinks, seenUndated }) {
    const feeds = getFeeds();
    const feed  = feeds.find(f => f.url === url);
    if (!feed) return;
    feed.lastPostTitle = lastPostTitle;
    feed.lastPostUnix  = lastPostUnix;
    feed.postedLinks   = postedLinks;
    feed.seenUndated   = seenUndated;
    saveFeeds(feeds);
}

module.exports = { getFeeds, addFeed, removeFeed, updateFeed };
