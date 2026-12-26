function prefixFirst(list, query, textOf) {
    const q = (query ?? '').toLowerCase();
    if (!q) return list;
    const starts = (entry) => (textOf(entry) ?? '').trim().toLowerCase().startsWith(q);
    return [...list.filter(starts), ...list.filter(entry => !starts(entry))];
}

module.exports = { prefixFirst };
