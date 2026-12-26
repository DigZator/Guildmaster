async function withinTime(live, ms, fallback) {
    const late = Symbol('late');
    let timer;
    live.catch(() => {});   // a failure after the deadline has nobody waiting for it
    const result = await Promise.race([live, new Promise(resolve => { timer = setTimeout(resolve, ms, late); })]);
    clearTimeout(timer);
    return result === late ? fallback() : result;
}

module.exports = { withinTime };
