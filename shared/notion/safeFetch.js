// The fetch the Notion client uses. Every request attempt (including the client's own 429 retries) first waits for a slot
// in the throttle. On top of the client's built-in retries it adds only the retries that cannot apply a write twice:
//   - a connection that was never made (see retryPolicy.js): any request, up to maxRetries more times;
//   - a server error (500, 502, 503, 504) or a dropped connection on a request that only READS (GET, or POST .../query or
//     .../search): up to maxRetries more times;
//   - a 429 is left to the client (it honours Retry-After), but the throttle is paused for that long so the other queued
//     requests do not keep hitting the limit.
// A write that gets a server error, a timeout or a dropped connection is NOT retried here: it may have been applied.
const { createThrottle } = require('./throttle');
const { isNeverSent, errorCode } = require('./retryPolicy');

const RETRY_STATUSES = new Set([500, 502, 503, 504]);

function isReadOnly(method, url) {
    const m = String(method || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD') return true;
    if (m !== 'POST') return false;
    let pathname = '';
    try { pathname = new URL(url).pathname; } catch { pathname = String(url); }
    return /\/(query|search)$/.test(pathname);
}

function retryAfterMs(res) {
    const raw = res.headers?.get?.('retry-after');
    const seconds = Number(raw);
    return Number.isFinite(seconds) && raw !== null && raw !== '' ? seconds * 1000 : 0;
}

function describe(init, url) {
    let pathname = '';
    try { pathname = new URL(url).pathname; } catch { pathname = String(url); }
    return `${String(init?.method || 'GET').toUpperCase()} ${pathname}`;
}

function createNotionFetch({
    throttle = createThrottle(),
    fetchImpl = (url, init) => fetch(url, init),
    sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms)),
    log = console,
    maxRetries = 2,
    retryDelayMs = 1000,
} = {}) {
    return async function notionFetch(url, init = {}) {
        const readOnly = isReadOnly(init.method, url);
        for (let attempt = 0; ; attempt++) {
            await throttle.acquire();
            let res;
            try {
                res = await fetchImpl(url, init);
            } catch (err) {
                if (attempt < maxRetries && (isNeverSent(err) || readOnly)) {
                    const delay = retryDelayMs * 2 ** attempt;
                    log.warn(`[notion] ${describe(init, url)} failed (${errorCode(err) ?? err?.message}); trying again in ${delay} ms (${attempt + 1} of ${maxRetries})`);
                    await sleep(delay);
                    continue;
                }
                throw err;
            }
            if (res.status === 429) {
                const wait = retryAfterMs(res);
                log.warn(`[notion] ${describe(init, url)} was rate limited (429); holding all Notion requests for ${wait} ms`);
                throttle.pauseFor(wait);
                return res;                         // the client retries it (and honours Retry-After)
            }
            if (readOnly && RETRY_STATUSES.has(res.status) && attempt < maxRetries) {
                const delay = retryDelayMs * 2 ** attempt;
                log.warn(`[notion] ${describe(init, url)} got ${res.status}; trying again in ${delay} ms (${attempt + 1} of ${maxRetries})`);
                try { await res.arrayBuffer(); } catch { /* the body is not needed */ }
                await sleep(delay);
                continue;
            }
            return res;
        }
    };
}

module.exports = { createNotionFetch, isReadOnly };
