const Parser = require('rss-parser');
const { EmbedBuilder } = require('discord.js');
const { getFeeds, updateFeed } = require('./store');

const parser = new Parser();

async function pollFeed(feed, client) {
    let parsed;
    try {
        parsed = await parser.parseURL(feed.url);
    } catch (err) {
        console.error(`RSS poll failed for ${feed.name}:`, err);
        return;
    }

    const items = parsed.items
        .map(item => ({
            title:     item.title,
            link:      item.link,
            unix:      item.isoDate ? Math.floor(new Date(item.isoDate).getTime() / 1000) : Math.floor(Date.now() / 1000),
            undated:   !item.isoDate,
            summary:   item.contentSnippet || item.summary || '',
            thumbnail: item.enclosure?.url || item['media:content']?.['$']?.url || null,
        }))
        .filter(item => item.undated
            ? !feed.seenUndated?.includes(item.link)
            : item.unix > feed.lastPostUnix
                || (item.unix === feed.lastPostUnix && feed.postedLinks && !feed.postedLinks.includes(item.link)))
        .sort((a, b) => a.unix - b.unix)
        .slice(0, 5); // max 5 per poll

    if (!items.length) return;

    const channel = await client.channels.fetch(feed.channelId);
    let lastUnix = feed.lastPostUnix;
    let postedLinks = feed.postedLinks ?? [];
    let seenUndated = feed.seenUndated ?? [];
    for (const item of items) {
        const embed = new EmbedBuilder()
            .setTitle(item.title)
            .setURL(item.link)
            .setDescription(item.summary.trim().slice(0, 300) || null)
            .setFooter({ text: feed.name })
            .setTimestamp(item.unix * 1000);
        if (item.thumbnail) embed.setImage(item.thumbnail);
        await channel.send({ embeds: [embed] });
        if (item.undated) {
            seenUndated = [...seenUndated, item.link].slice(-100);
        } else {
            postedLinks = item.unix === lastUnix ? [...postedLinks, item.link] : [item.link];
            lastUnix = item.unix;
        }
        updateFeed(feed.url, { lastPostTitle: item.title, lastPostUnix: lastUnix, postedLinks, seenUndated });
    }
}

let polling = false;

async function pollAllFeeds(client) {
    if (polling) return;
    polling = true;
    try {
        for (const feed of getFeeds()) {
            try { await pollFeed(feed, client); } catch (err) { console.error(`RSS post failed for ${feed.name}:`, err); }
        }
    } catch (err) {
        console.error('RSS poll could not run:', err);
    } finally {
        polling = false;
    }
}

module.exports = { pollAllFeeds };
