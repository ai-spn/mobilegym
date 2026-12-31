/**
 * GardenING Reverse Proxy Module (Scheme B)
 *
 * Proxies https://www.wanyiwan.top/* under same-origin path `/garden-proxy/<slotId>/*`:
 * - Maintains an isolated per-slot Cookie Jar persisted in `.garden-profiles/<slotId>/proxy-cookies.json`
 * - Strips frame-blocking headers (X-Frame-Options, CSP, COOP/COEP/CORP)
 * - Rewrites upstream absolute URLs & redirects to stay inside `/garden-proxy/<slotId>/`
 * - Injects a same-origin bridge shim + app-client's JShield-safe readonly sampler into HTML responses
 * - Supports clearing per-slot proxy cookies
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

const UPSTREAM_ORIGIN = 'https://www.wanyiwan.top';
const UPSTREAM_HOST = 'www.wanyiwan.top';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const STRIP_RESPONSE_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
  'cross-origin-opener-policy',
  'cross-origin-embedder-policy',
  'cross-origin-resource-policy',
  'strict-transport-security',
  'content-length',
  'transfer-encoding',
  'connection',
  'set-cookie',
]);

// ---- Per-Slot Persistent Cookie Jar ----

class SlotCookieJar {
  constructor(filePath) {
    this.filePath = filePath;
    this.cookies = new Map(); // name -> { value, path, expires }
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v === 'object' && typeof v.value === 'string') {
            this.cookies.set(k, v);
          }
        }
      }
    } catch {
      // Ignore corrupt cookie file
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const obj = {};
      const now = Date.now();
      for (const [k, v] of this.cookies.entries()) {
        if (v.expires && v.expires < now) continue;
        obj[k] = v;
      }
      fs.writeFileSync(this.filePath, JSON.stringify(obj, null, 2), 'utf8');
    } catch {
      // Ignore disk error
    }
  }

  ingestSetCookies(setCookieHeaders) {
    if (!setCookieHeaders) return;
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    let changed = false;
    for (const header of list) {
      if (typeof header !== 'string') continue;
      const parts = header.split(';').map((s) => s.trim());
      if (!parts[0]) continue;
      const eqIdx = parts[0].indexOf('=');
      if (eqIdx <= 0) continue;
      const name = parts[0].slice(0, eqIdx).trim();
      const value = parts[0].slice(eqIdx + 1).trim();

      let expires = null;
      let cookiePath = '/';
      for (let i = 1; i < parts.length; i++) {
        const attr = parts[i];
        const aEq = attr.indexOf('=');
        const aKey = (aEq > 0 ? attr.slice(0, aEq) : attr).trim().toLowerCase();
        const aVal = aEq > 0 ? attr.slice(aEq + 1).trim() : '';
        if (aKey === 'max-age') {
          const sec = Number(aVal);
          if (!Number.isNaN(sec)) {
            expires = Date.now() + sec * 1000;
          }
        } else if (aKey === 'expires') {
          const ts = Date.parse(aVal);
          if (!Number.isNaN(ts)) expires = ts;
        } else if (aKey === 'path' && aVal) {
          cookiePath = aVal;
        }
      }

      if (expires !== null && expires <= Date.now()) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, { value, path: cookiePath, expires });
      }
      changed = true;
    }
    if (changed) this.save();
  }

  getCookieHeader(reqPath = '/') {
    const now = Date.now();
    const pairs = [];
    for (const [name, entry] of this.cookies.entries()) {
      if (entry.expires && entry.expires < now) {
        this.cookies.delete(name);
        continue;
      }
      if (!entry.path || reqPath.startsWith(entry.path)) {
        pairs.push(`${name}=${entry.value}`);
      }
    }
    return pairs.join('; ');
  }

  count() {
    const now = Date.now();
    let n = 0;
    for (const entry of this.cookies.values()) {
      if (!entry.expires || entry.expires >= now) n++;
    }
    return n;
  }

  clear() {
    this.cookies.clear();
    try {
      if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
    } catch {}
  }
}

// ---- Proxy Controller ----

export function createGardenProxy({ profilesRoot, getBridgeModules }) {
  const jars = new Map();

  function getJar(slotId) {
    let jar = jars.get(slotId);
    if (!jar) {
      jar = new SlotCookieJar(path.join(profilesRoot, slotId, 'proxy-cookies.json'));
      jars.set(slotId, jar);
    }
    return jar;
  }

  function clearSlotCookies(slotId) {
    getJar(slotId).clear();
  }

  function getSlotCookieCount(slotId) {
    return getJar(slotId).count();
  }

  function buildInjectedHeadHtml(slotId) {
    const bridgeMods = getBridgeModules();
    const samplerCode = bridgeMods.buildReadOnlySamplerScript
      ? bridgeMods.buildReadOnlySamplerScript({ intervalMs: 8000 })
      : '';
    const safeSamplerJson = JSON.stringify(samplerCode);
    const safeSlotJson = JSON.stringify(slotId);
    const prefixJson = JSON.stringify(`/garden-proxy/${encodeURIComponent(slotId)}`);

    return `<script data-garden-proxy-shim="1">
(function(){
  var SLOT_ID = ${safeSlotJson};
  var PROXY_PREFIX = ${prefixJson};
  var SAMPLER_CODE = ${safeSamplerJson};

  function relayToParent(raw) {
    try {
      var str = typeof raw === 'string' ? raw : JSON.stringify(raw);
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          source: 'garden-proxy-relay',
          slotId: SLOT_ID,
          raw: str
        }, '*');
      }
    } catch (e) {}
  }

  if (!window.ReactNativeWebView) {
    window.ReactNativeWebView = { postMessage: relayToParent };
  }

  // Listen for command scripts dispatched from MobileGym GardenApp parent
  window.addEventListener('message', function(ev) {
    try {
      var d = ev && ev.data;
      if (!d || d.source !== 'garden-proxy-exec' || d.slotId !== SLOT_ID || !d.code) return;
      (0, eval)(d.code);
      // Also forward into accessible same-origin child iframes (e.g. /gameIframe)
      var frames = document.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) {
        try {
          var cw = frames[i].contentWindow;
          if (cw && cw !== window) {
            if (!cw.ReactNativeWebView) {
              cw.ReactNativeWebView = { postMessage: relayToParent };
            }
            cw.eval(d.code);
          }
        } catch (e2) {}
      }
    } catch (err) {
      relayToParent({
        source: 'garden-app-bridge',
        type: 'BRIDGE_LOG',
        level: 'error',
        message: 'Proxy exec error: ' + String(err)
      });
    }
  });

  function installSampler() {
    if (!SAMPLER_CODE) return;
    try {
      (0, eval)(SAMPLER_CODE);
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installSampler, { once: true });
  } else {
    installSampler();
  }
  setTimeout(installSampler, 2000);
})();
</script>`;
  }

  function rewriteHtml(html, slotId) {
    const prefix = `/garden-proxy/${encodeURIComponent(slotId)}`;
    // Rewrite explicit https://www.wanyiwan.top/ references to stay same-origin
    let out = html.replace(/https?:\/\/www\.wanyiwan\.top\//g, `${prefix}/`);
    const shim = buildInjectedHeadHtml(slotId);
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head[^>]*>/i, (m) => `${m}\n${shim}`);
    } else {
      out = `${shim}\n${out}`;
    }
    return out;
  }

  function rewriteLocation(locationVal, slotId) {
    if (!locationVal) return locationVal;
    const prefix = `/garden-proxy/${encodeURIComponent(slotId)}`;
    if (locationVal.startsWith(UPSTREAM_ORIGIN)) {
      return `${prefix}${locationVal.slice(UPSTREAM_ORIGIN.length) || '/'}`;
    }
    if (locationVal.startsWith('/')) {
      return `${prefix}${locationVal}`;
    }
    return locationVal;
  }

  function handleHttpRequest(req, res) {
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    const match = urlObj.pathname.match(/^\/garden-proxy\/([^/]+)(\/.*)?$/);
    if (!match) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Invalid garden-proxy path');
      return;
    }

    const slotId = decodeURIComponent(match[1]);
    const upstreamPath = (match[2] || '/') + (urlObj.search || '');
    const jar = getJar(slotId);

    const reqHeaders = { ...req.headers };
    delete reqHeaders['host'];
    delete reqHeaders['origin'];
    delete reqHeaders['referer'];
    delete reqHeaders['accept-encoding']; // Simplify HTML rewriting by requesting uncompressed or handling gzip explicitly
    reqHeaders['host'] = UPSTREAM_HOST;
    reqHeaders['origin'] = UPSTREAM_ORIGIN;
    reqHeaders['referer'] = `${UPSTREAM_ORIGIN}/`;
    reqHeaders['user-agent'] = DESKTOP_UA;
    reqHeaders['accept-encoding'] = 'gzip, deflate, br';

    const cookieHeader = jar.getCookieHeader(match[2] || '/');
    if (cookieHeader) {
      reqHeaders['cookie'] = cookieHeader;
    } else {
      delete reqHeaders['cookie'];
    }

    const upstreamReq = https.request(
      {
        hostname: UPSTREAM_HOST,
        port: 443,
        path: upstreamPath,
        method: req.method,
        headers: reqHeaders,
        timeout: 25_000,
      },
      (upstreamRes) => {
        jar.ingestSetCookies(upstreamRes.headers['set-cookie']);

        const outHeaders = {};
        for (const [key, value] of Object.entries(upstreamRes.headers)) {
          const lower = key.toLowerCase();
          if (STRIP_RESPONSE_HEADERS.has(lower)) continue;
          if (lower === 'location' && typeof value === 'string') {
            outHeaders[key] = rewriteLocation(value, slotId);
          } else {
            outHeaders[key] = value;
          }
        }
        outHeaders['cache-control'] = 'no-store';

        const contentType = String(upstreamRes.headers['content-type'] || '').toLowerCase();
        const isHtml = contentType.includes('text/html');

        if (!isHtml) {
          res.writeHead(upstreamRes.statusCode || 200, outHeaders);
          upstreamRes.pipe(res);
          return;
        }

        // Buffer & decompress HTML so we can inject the same-origin bridge shim
        const chunks = [];
        upstreamRes.on('data', (chunk) => chunks.push(chunk));
        upstreamRes.on('end', () => {
          const rawBuf = Buffer.concat(chunks);
          const enc = String(upstreamRes.headers['content-encoding'] || '').toLowerCase();

          const finishHtml = (decodedBuf) => {
            delete outHeaders['content-encoding'];
            const html = decodedBuf.toString('utf8');
            const rewritten = rewriteHtml(html, slotId);
            const finalBuf = Buffer.from(rewritten, 'utf8');
            outHeaders['content-length'] = String(finalBuf.length);
            res.writeHead(upstreamRes.statusCode || 200, outHeaders);
            res.end(finalBuf);
          };

          if (enc === 'gzip') {
            zlib.gunzip(rawBuf, (err, out) => finishHtml(err ? rawBuf : out));
          } else if (enc === 'br') {
            zlib.brotliDecompress(rawBuf, (err, out) => finishHtml(err ? rawBuf : out));
          } else if (enc === 'deflate') {
            zlib.inflate(rawBuf, (err, out) => finishHtml(err ? rawBuf : out));
          } else {
            finishHtml(rawBuf);
          }
        });
      },
    );

    upstreamReq.on('timeout', () => {
      upstreamReq.destroy(new Error('Upstream timeout'));
    });

    upstreamReq.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end(`Garden Proxy Error: ${err.message}`);
    });

    req.pipe(upstreamReq);
  }

  return {
    handleHttpRequest,
    clearSlotCookies,
    getSlotCookieCount,
  };
}
