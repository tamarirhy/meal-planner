// Downloads a web page for the recipe importer.
//
// The server fetches a URL that a user typed, which is risky: someone could type an
// address that points at a private network (for example http://localhost or a cloud
// metadata address) and make our server read it. So every address is checked first.

const dns = require('node:dns').promises;
const net = require('node:net');

class UserError extends Error {} // a problem we can explain to the user

// True for addresses that are not on the public internet.
function isBlockedAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); // IPv4 written inside IPv6
    if (mapped) return isBlockedAddress(mapped[1]);
    return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80');
  }
  return true;
}

async function checkUrl(url) {
  if (!['http:', 'https:'].includes(url.protocol)) throw new UserError('Only http and https links work.');
  if (url.port && !['80', '443'].includes(url.port)) throw new UserError('That link uses an unsupported port.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(isBlockedAddress)) throw new UserError('That link is not allowed.');
}

async function fetchHtml(urlString, { maxRedirects = 3, timeoutMs = 8000, maxBytes = 2_000_000 } = {}) {
  let url;
  try { url = new URL(urlString); } catch { throw new UserError('That does not look like a link.'); }

  for (let hop = 0; hop <= maxRedirects; hop++) {
    try { await checkUrl(url); } catch (e) {
      if (e instanceof UserError) throw e;
      throw new UserError('Could not find that website.');
    }
    let res;
    try {
      res = await fetch(url, {
        redirect: 'manual', // follow redirects ourselves so each one is checked too
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MealPlannerBot/1.0)', Accept: 'text/html' },
      });
    } catch {
      throw new UserError('Could not open that link. The site may be slow or blocking us.');
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = new URL(res.headers.get('location'), url);
      continue;
    }
    if (!res.ok) throw new UserError(`That site returned an error (${res.status}).`);
    if (!(res.headers.get('content-type') || '').includes('html')) throw new UserError('That link is not a web page.');

    // Read at most maxBytes so a huge page cannot use up the server's memory.
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    reader.cancel().catch(() => {});
    return Buffer.concat(chunks).toString('utf8');
  }
  throw new UserError('That link redirected too many times.');
}

module.exports = { fetchHtml, isBlockedAddress, UserError };
