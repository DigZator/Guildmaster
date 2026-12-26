const fs = require('fs');
const https = require('https');

// Maximum size of attachment allowd in bytes
const DEFAULT_MAX_BYTES = 25 * 1024 * 1024; // 25 MB
const REDIRECT_CODES = [
    301, // Moved Permanently 
    302, // Found
    303, // See Other
    307, // Temporary Redirect
    308  // Permanent Redirect
];

// Downloads an attachment from a URL to a destination file path
function downloadAttachment(
    url,    // URL of the attachment to download
    dest,   // Destination file path to save the attachment
    { 
        maxBytes = DEFAULT_MAX_BYTES,   // Maximum size of attachment allowed
        redirects = 3,                  // Maximum number of redirects to follow
        timeoutMs = 0,                  // Idle timeout in milliseconds (0 means no timeout)
        deadlineMs = 5 * 60 * 1000      // Longest one request may take in total
    } = {}) {
    return new Promise((resolve, reject) => {
        // Cleanup partial output on failure
        const fail = err => {
            // Remove the half-written file so no corrupt attachment is left behind
            fs.unlink(dest, () => {});
            reject(err);
        };

        const req = https.get(url, res => {
            // Follow redirects, up to the allowed hop count
            if (REDIRECT_CODES.includes(res.statusCode) && res.headers.location) {
                // Discard the redirect body so the socket is freed
                res.resume();
                if (redirects <= 0) return reject(new Error('Too many redirects'));
                // Resolve relative location headers against the current URL
                const next = new URL(res.headers.location, url).toString();
                return downloadAttachment(next, dest, { maxBytes, redirects: redirects - 1, timeoutMs, deadlineMs }).then(resolve, reject);
            }

            // Anything other than 200 IJ us treated as a failed download
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`Download failed (HTTP ${res.statusCode})`));
            }

            // Reject early using the declared size, before downloading any data
            const declared = Number(res.headers['content-length']);
            if (declared && declared > maxBytes) {
                res.resume();
                return reject(new Error('File is too large'));
            }

            const file = fs.createWriteStream(dest);
            let received = 0;

            // Conut bytes as they arrive, since content-length can be missing or wrong
            res.on('data', chunk => {
                received += chunk.length;
                if (received > maxBytes) res.destroy(new Error('File is too large'));
            });
            // Close the file handle before cleanup so the partial file can be deleted
            res.on('error', err => { file.destroy(); fail(err); });
            file.on('error', fail);
            // Resolve only after the file is flushed and closed
            file.on('finish', () => file.close(() => resolve(dest)));
            // Stream response to the disk
            res.pipe(file);
        });

        // Abort the request id it stalls longer than configured timeout
        if (timeoutMs) req.setTimeout(timeoutMs, () => req.destroy(new Error('Download timed out')));
        // The idle timeout does not stop a transfer that trickles, so also limit the total time
        const deadline = setTimeout(() => req.destroy(new Error('Download timed out')), deadlineMs);
        req.on('close', () => clearTimeout(deadline));
        // Handle connection-level errors
        req.on('error', fail);
    });
}

module.exports = { downloadAttachment };
