#!/usr/bin/env node
/**
 * GardenING Multi-Instance Browser Pool Server (Scheme A)
 *
 * Manages isolated Chromium browser profiles (one per account slot),
 * reuses wdhysj-app/app-client's JShield-safe bridge sampler & command executor
 * directly via esbuild dynamic loading, and exposes a clean HTTP API for
 * MobileGym's GardenApp frontend.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer';
import { build as esbuild } from 'esbuild';
import { createGardenProxy } from './garden_proxy.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILEGYM_ROOT = path.resolve(__dirname, '..');
const PROFILES_ROOT = path.resolve(MOBILEGYM_ROOT, '.garden-profiles');
const CACHE_ROOT = path.resolve(MOBILEGYM_ROOT, '.garden-bridge-cache');

const PORT = Number(process.env.GARDEN_POOL_PORT || 3099);
const HOST = process.env.GARDEN_POOL_HOST || '127.0.0.1';
const CHROME_PATH = process.env.GARDEN_CHROME_PATH || '/usr/bin/google-chrome';
const WDHYSJ_ROOT = process.env.WDHYSJ_APP_ROOT || path.resolve(MOBILEGYM_ROOT, '../wdhysj-app');
const APP_CLIENT_BRIDGE_DIR = path.join(WDHYSJ_ROOT, 'app-client', 'src', 'game', 'bridge');
const EXTENSION_DIR = path.join(WDHYSJ_ROOT, 'local-no-auth');

const DEFAULT_GAME_URL = 'https://www.wanyiwan.top/game/xjskp';
const DEFAULT_HOME_URL = 'https://www.wanyiwan.top/';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const VIEWPORT_PRESETS = {
  phone: { width: 420, height: 760, deviceScaleFactor: 1 },
  ipad: { width: 768, height: 960, deviceScaleFactor: 1 },
  'ipad-landscape': { width: 1024, height: 680, deviceScaleFactor: 1 },
};
const DEFAULT_VIEWPORT_PRESET = 'phone';
const MAX_LOGS_PER_SLOT = 150;

const SLOT_DEFS = [
  { id: 'slot-1', name: '账号 1' },
  { id: 'slot-2', name: '账号 2' },
  { id: 'slot-3', name: '账号 3' },
  { id: 'slot-4', name: '账号 4' },
];

// ---- Dynamic Bridge Loader (reuses wdhysj-app/app-client bridge TS directly) ----

let bridgeModules = {
  loaded: false,
  error: null,
  buildReadOnlySamplerScript: null,
  buildCommandDispatchScript: null,
  parseBridgeMessage: null,
};

async function loadAppClientBridge() {
  try {
    fs.mkdirSync(CACHE_ROOT, { recursive: true });
    const entryPoints = [
      path.join(APP_CLIENT_BRIDGE_DIR, 'bridge.ts'),
      path.join(APP_CLIENT_BRIDGE_DIR, 'readonly-sampler.ts'),
      path.join(APP_CLIENT_BRIDGE_DIR, 'command-executor.ts'),
    ];
    for (const p of entryPoints) {
      if (!fs.existsSync(p)) {
        throw new Error(`Bridge source not found: ${p}`);
      }
    }

    await esbuild({
      entryPoints,
      outdir: CACHE_ROOT,
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node20',
      logLevel: 'silent',
    });

    const bridgeMod = await import(`${pathToFileURL(path.join(CACHE_ROOT, 'bridge.js')).href}?t=${Date.now()}`);
    const samplerMod = await import(`${pathToFileURL(path.join(CACHE_ROOT, 'readonly-sampler.js')).href}?t=${Date.now()}`);
    const execMod = await import(`${pathToFileURL(path.join(CACHE_ROOT, 'command-executor.js')).href}?t=${Date.now()}`);

    bridgeModules = {
      loaded: true,
      error: null,
      buildReadOnlySamplerScript: samplerMod.buildReadOnlySamplerScript,
      buildCommandDispatchScript: execMod.buildCommandDispatchScript,
      parseBridgeMessage: bridgeMod.parseBridgeMessage,
    };
    console.log('[garden-pool] Loaded app-client bridge modules from', APP_CLIENT_BRIDGE_DIR);
  } catch (err) {
    bridgeModules = {
      loaded: false,
      error: err instanceof Error ? err.message : String(err),
      buildReadOnlySamplerScript: null,
      buildCommandDispatchScript: null,
      parseBridgeMessage: null,
    };
    console.warn('[garden-pool] Failed to load app-client bridge modules:', bridgeModules.error);
  }
}

// ---- Helpers ----

function applyRenderMode(rawUrl, renderType) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname === 'www.wanyiwan.top' && /^\/game\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname)) {
      if (!renderType || renderType === 'auto') {
        parsed.searchParams.delete('renderType');
      } else {
        parsed.searchParams.set('renderType', renderType);
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function nowIso() {
  return new Date().toISOString();
}

// ---- Slot State ----

class GardenSlot {
  constructor(id, name) {
    this.id = id;
    this.name = name;
    this.profileDir = path.join(PROFILES_ROOT, id);
    this.status = 'stopped'; // 'stopped' | 'starting' | 'running' | 'error'
    this.lastError = null;
    this.renderType = 'lyra';
    this.viewportPreset = DEFAULT_VIEWPORT_PRESET;
    this.viewport = { ...VIEWPORT_PRESETS[DEFAULT_VIEWPORT_PRESET] };
    this.currentUrl = applyRenderMode(DEFAULT_GAME_URL, this.renderType);
    this.pageTitle = '';
    this.startedAt = null;
    this.browser = null;
    this.page = null;
    this.bridgeState = 'idle'; // 'idle' | 'waiting' | 'connected'
    this.bridgeDetail = '未启动';
    this.snapshot = null;
    this.lastScreenshotAt = 0;
    this.lastScreenshotBuf = null;
    this.screenshotInFlight = null;
    this.logs = [];
    this.pendingCommands = new Map();
    this.samplerScript = '';
  }

  addLog(level, message, extra) {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: Date.now(),
      time: nowIso(),
      level,
      message,
      ...(extra ? { extra } : {}),
    };
    this.logs.unshift(entry);
    if (this.logs.length > MAX_LOGS_PER_SLOT) {
      this.logs.length = MAX_LOGS_PER_SLOT;
    }
  }

  toSummary() {
    const profileExists = fs.existsSync(this.profileDir);
    return {
      id: this.id,
      name: this.name,
      status: this.status,
      lastError: this.lastError,
      renderType: this.renderType,
      currentUrl: this.currentUrl,
      pageTitle: this.pageTitle,
      startedAt: this.startedAt,
      bridgeState: this.bridgeState,
      bridgeDetail: this.bridgeDetail,
      snapshot: this.snapshot,
      profileExists,
      proxyCookieCount: gardenProxy.getSlotCookieCount(this.id),
      logCount: this.logs.length,
      viewportPreset: this.viewportPreset,
      viewport: this.viewport,
    };
  }

  handleBridgeRawMessage(raw) {
    const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
    let parsed = null;
    if (bridgeModules.parseBridgeMessage) {
      try {
        parsed = bridgeModules.parseBridgeMessage(text);
      } catch {
        parsed = null;
      }
    }
    if (!parsed) {
      try {
        const obj = JSON.parse(text);
        if (obj && obj.source === 'garden-app-bridge') parsed = obj;
      } catch {
        return;
      }
    }
    if (!parsed) return;

    if (parsed.type === 'BRIDGE_SNAPSHOT' && parsed.data) {
      this.snapshot = parsed.data;
      this.bridgeState = parsed.data.inGame ? 'connected' : 'waiting';
      this.bridgeDetail = parsed.data.inGame
        ? `游戏中 (${parsed.frameKind || 'frame'})`
        : parsed.data.atIndexEnter
          ? '登录/进服页'
          : '页面已加载，等待进服';
    } else if (parsed.type === 'BRIDGE_STATUS') {
      this.bridgeState = parsed.inGame ? 'connected' : parsed.bridgeReady ? 'waiting' : 'idle';
      this.bridgeDetail = parsed.detail || (parsed.inGame ? '已连接' : '等待游戏就绪');
    } else if (parsed.type === 'BRIDGE_LOG') {
      this.addLog(parsed.level || 'info', `[Bridge] ${parsed.message || ''}`);
    } else if (parsed.type === 'BRIDGE_CMD_RESULT') {
      const reqId = parsed.requestId;
      const pending = reqId ? this.pendingCommands.get(reqId) : null;
      const msg = `${parsed.command}: ${parsed.ok ? '成功' : '失败'} - ${parsed.detail || ''}`;
      this.addLog(parsed.ok ? 'info' : 'warn', `[CMD] ${msg}`, parsed.data);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingCommands.delete(reqId);
        pending.resolve({
          ok: Boolean(parsed.ok),
          command: parsed.command,
          requestId: reqId,
          detail: parsed.detail || '',
          data: parsed.data || null,
        });
      }
    }
  }

  async injectSamplerIntoAllFrames(forceReinstall = false) {
    if (!this.page || this.page.isClosed()) return;
    if (!bridgeModules.buildReadOnlySamplerScript) return;
    const script = bridgeModules.buildReadOnlySamplerScript({
      intervalMs: 8000,
      forceReinstall,
    });
    const frames = this.page.frames();
    for (const frame of frames) {
      try {
        await frame.evaluate((code) => {
          if (!window.ReactNativeWebView && typeof window.__gardenHostPostMessage === 'function') {
            window.ReactNativeWebView = {
              postMessage: (msg) => {
                try {
                  window.__gardenHostPostMessage(typeof msg === 'string' ? msg : JSON.stringify(msg));
                } catch {}
              },
            };
          }
          // eslint-disable-next-line no-eval
          (0, eval)(code);
        }, script);
      } catch {
        // Cross-origin or detached frame — ignore
      }
    }
  }

  async start(options = {}) {
    if (this.status === 'running' && this.browser && this.page && !this.page.isClosed()) {
      if (options.url || options.renderType) {
        await this.navigate(options.url || this.currentUrl, options.renderType);
      }
      return this.toSummary();
    }
    if (this.status === 'starting') {
      return this.toSummary();
    }

    this.status = 'starting';
    this.lastError = null;
    this.bridgeState = 'waiting';
    this.bridgeDetail = '正在启动独立浏览器实例...';
    if (options.renderType) {
      this.renderType = options.renderType;
    }
    if (options.viewportPreset && VIEWPORT_PRESETS[options.viewportPreset]) {
      this.viewportPreset = options.viewportPreset;
      this.viewport = { ...VIEWPORT_PRESETS[options.viewportPreset] };
    }
    const targetUrl = applyRenderMode(options.url || this.currentUrl || DEFAULT_GAME_URL, this.renderType);
    this.currentUrl = targetUrl;

    fs.mkdirSync(this.profileDir, { recursive: true });
    this.addLog('info', `启动实例 (${this.id})，目标: ${targetUrl}`);

    try {
      const args = [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-blink-features=AutomationControlled',
        `--window-size=${this.viewport.width},${this.viewport.height}`,
      ];

      if (options.loadExtension && fs.existsSync(EXTENSION_DIR)) {
        args.push(`--disable-extensions-except=${EXTENSION_DIR}`);
        args.push(`--load-extension=${EXTENSION_DIR}`);
        this.addLog('info', `已启用 Chrome 扩展加载: ${EXTENSION_DIR}`);
      }

      const browser = await puppeteer.launch({
        executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
        headless: 'new',
        userDataDir: this.profileDir,
        defaultViewport: this.viewport,
        args,
      });

      this.browser = browser;
      browser.on('disconnected', () => {
        if (this.browser === browser) {
          this.status = 'stopped';
          this.browser = null;
          this.page = null;
          this.bridgeState = 'idle';
          this.bridgeDetail = '浏览器已关闭';
          this.addLog('info', '浏览器实例已断开');
        }
      });

      const pages = await browser.pages();
      const page = pages[0] || (await browser.newPage());
      this.page = page;
      await page.setViewport(this.viewport);
      await page.setUserAgent(DESKTOP_UA);

      // Expose host bridge callback (works in main frame; iframes relay via postMessage to top)
      await page.exposeFunction('__gardenHostPostMessage', (msg) => {
        this.handleBridgeRawMessage(msg);
      });

      const samplerScript = bridgeModules.buildReadOnlySamplerScript
        ? bridgeModules.buildReadOnlySamplerScript({ intervalMs: 8000 })
        : '';
      this.samplerScript = samplerScript;

      await page.evaluateOnNewDocument((code) => {
        try {
          if (!window.ReactNativeWebView && typeof window.__gardenHostPostMessage === 'function') {
            window.ReactNativeWebView = {
              postMessage: (msg) => {
                try {
                  window.__gardenHostPostMessage(typeof msg === 'string' ? msg : JSON.stringify(msg));
                } catch {}
              },
            };
          }
          if (code) {
            const install = () => {
              try {
                // eslint-disable-next-line no-eval
                (0, eval)(code);
              } catch {}
            };
            if (document.readyState === 'loading') {
              document.addEventListener('DOMContentLoaded', install, { once: true });
            } else {
              install();
            }
          }
        } catch {}
      }, samplerScript);

      page.on('framenavigated', async (frame) => {
        if (frame === page.mainFrame()) {
          this.currentUrl = frame.url();
          try {
            this.pageTitle = await page.title();
          } catch {}
        }
        setTimeout(() => {
          void this.injectSamplerIntoAllFrames(false);
        }, 1200);
      });

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          this.addLog('warn', `[Console] ${msg.text().slice(0, 200)}`);
        }
      });

      try {
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        this.currentUrl = page.url();
        this.pageTitle = await page.title().catch(() => '');
      } catch (navErr) {
        this.addLog('warn', `页面加载超时或中断: ${navErr instanceof Error ? navErr.message : String(navErr)}`);
      }

      this.status = 'running';
      this.startedAt = Date.now();
      this.bridgeDetail = '页面已打开，等待游戏就绪';
      this.addLog('info', `实例已就绪: ${this.currentUrl}`);

      // Trigger initial sampler injection across all frames
      setTimeout(() => {
        void this.injectSamplerIntoAllFrames(true);
      }, 1500);

      return this.toSummary();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.status = 'error';
      this.lastError = msg;
      this.bridgeState = 'idle';
      this.bridgeDetail = `启动失败: ${msg}`;
      this.addLog('error', `启动失败: ${msg}`);
      if (this.browser) {
        try {
          await this.browser.close();
        } catch {}
        this.browser = null;
        this.page = null;
      }
      throw err;
    }
  }

  async stop() {
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {}
    }
    this.browser = null;
    this.page = null;
    this.status = 'stopped';
    this.bridgeState = 'idle';
    this.bridgeDetail = '已停止';
    this.lastScreenshotBuf = null;
    this.addLog('info', '实例已停止（登录态已保存在独立 Profile 中）');
    return this.toSummary();
  }

  async navigate(url, renderType) {
    if (renderType) {
      this.renderType = renderType;
    }
    const targetUrl = applyRenderMode(url || this.currentUrl || DEFAULT_GAME_URL, this.renderType);
    this.currentUrl = targetUrl;
    if (!this.page || this.page.isClosed()) {
      return this.start({ url: targetUrl, renderType: this.renderType });
    }
    this.addLog('info', `跳转到: ${targetUrl}`);
    await this.page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    this.currentUrl = this.page.url();
    this.pageTitle = await this.page.title().catch(() => '');
    setTimeout(() => void this.injectSamplerIntoAllFrames(true), 1500);
    return this.toSummary();
  }

  async captureScreen(quality = 68) {
    if (!this.page || this.page.isClosed()) {
      return null;
    }
    const now = Date.now();
    if (this.lastScreenshotBuf && now - this.lastScreenshotAt < 250) {
      return this.lastScreenshotBuf;
    }
    if (this.screenshotInFlight) {
      return this.screenshotInFlight;
    }
    this.screenshotInFlight = this.page
      .screenshot({
        type: 'jpeg',
        quality: Math.max(30, Math.min(90, Number(quality) || 68)),
      })
      .then((buf) => {
        this.lastScreenshotBuf = Buffer.from(buf);
        this.lastScreenshotAt = Date.now();
        return this.lastScreenshotBuf;
      })
      .catch(() => this.lastScreenshotBuf)
      .finally(() => {
        this.screenshotInFlight = null;
      });
    return this.screenshotInFlight;
  }

  async setViewportPreset(preset) {
    if (!VIEWPORT_PRESETS[preset]) {
      throw new Error(`Unsupported viewport preset: ${preset}`);
    }
    this.viewportPreset = preset;
    this.viewport = { ...VIEWPORT_PRESETS[preset] };
    if (this.page && !this.page.isClosed()) {
      await this.page.setViewport(this.viewport);
      this.lastScreenshotAt = 0;
    }
    this.addLog('info', `切换视口: ${preset} (${this.viewport.width}x${this.viewport.height})`);
    return this.toSummary();
  }

  async handleInput(payload) {
    if (!this.page || this.page.isClosed()) {
      throw new Error('实例未运行');
    }
    const { type } = payload;
    if (type === 'click') {
      const rx = Math.max(0, Math.min(1, Number(payload.x ?? 0.5)));
      const ry = Math.max(0, Math.min(1, Number(payload.y ?? 0.5)));
      const px = Math.round(rx * this.viewport.width);
      const py = Math.round(ry * this.viewport.height);
      await this.page.mouse.click(px, py);
      this.lastScreenshotAt = 0;
      return { ok: true, x: px, y: py };
    }
    if (type === 'drag') {
      const fx = Math.round(Math.max(0, Math.min(1, Number(payload.fromX ?? 0.5))) * this.viewport.width);
      const fy = Math.round(Math.max(0, Math.min(1, Number(payload.fromY ?? 0.5))) * this.viewport.height);
      const tx = Math.round(Math.max(0, Math.min(1, Number(payload.toX ?? 0.5))) * this.viewport.width);
      const ty = Math.round(Math.max(0, Math.min(1, Number(payload.toY ?? 0.5))) * this.viewport.height);
      const steps = Math.max(4, Math.min(24, Number(payload.steps || 10)));

      // Check whether the start point is on a canvas/iframe game area vs normal scrollable DOM
      const isCanvasLike = await this.page
        .evaluate((x, y) => {
          const el = document.elementFromPoint(x, y);
          if (!el) return false;
          const tag = el.tagName ? el.tagName.toUpperCase() : '';
          return tag === 'CANVAS' || tag === 'IFRAME';
        }, fx, fy)
        .catch(() => false);

      if (isCanvasLike) {
        await this.page.mouse.move(fx, fy);
        await this.page.mouse.down();
        await this.page.mouse.move(tx, ty, { steps });
        await this.page.mouse.up();
      } else {
        // On normal web pages (like wanyiwan homepage), drag acts like touch scroll
        await this.page.mouse.move(fx, fy);
        await this.page.mouse.wheel({ deltaX: fx - tx, deltaY: fy - ty });
      }
      this.lastScreenshotAt = 0;
      return { ok: true, from: [fx, fy], to: [tx, ty], mode: isCanvasLike ? 'mouse-drag' : 'scroll' };
    }
    if (type === 'wheel') {
      const dx = Number(payload.deltaX || 0);
      const dy = Number(payload.deltaY || 0);
      await this.page.mouse.wheel({ deltaX: dx, deltaY: dy });
      this.lastScreenshotAt = 0;
      return { ok: true };
    }
    if (type === 'type') {
      const text = String(payload.text || '');
      if (text) {
        await this.page.keyboard.type(text, { delay: 20 });
      }
      this.lastScreenshotAt = 0;
      return { ok: true };
    }
    if (type === 'key') {
      const key = String(payload.key || 'Enter');
      await this.page.keyboard.press(key);
      this.lastScreenshotAt = 0;
      return { ok: true };
    }
    if (type === 'reload') {
      await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
      this.lastScreenshotAt = 0;
      setTimeout(() => void this.injectSamplerIntoAllFrames(true), 1500);
      return { ok: true };
    }
    if (type === 'back') {
      await this.page.goBack({ waitUntil: 'domcontentloaded', timeout: 10_000 }).catch(() => {});
      this.lastScreenshotAt = 0;
      return { ok: true };
    }
    throw new Error(`Unsupported input type: ${type}`);
  }

  async dispatchCommand(command, params = {}) {
    if (!this.page || this.page.isClosed()) {
      throw new Error('实例未运行，请先启动该账号实例');
    }
    if (!bridgeModules.buildCommandDispatchScript) {
      throw new Error(`桥接执行器未加载: ${bridgeModules.error || 'unknown'}`);
    }

    const requestId = `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const script = bridgeModules.buildCommandDispatchScript({
      requestId,
      command,
      params,
    });

    this.addLog('info', `下发指令: ${command}`);

    const resultPromise = new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingCommands.delete(requestId);
        resolve({
          ok: false,
          command,
          requestId,
          detail: '等待游戏响应超时（请确认已登录并进入游戏画面）',
          data: null,
        });
      }, 12_000);
      this.pendingCommands.set(requestId, { resolve, timer });
    });

    // Execute across all frames (main + game iframe); the frame owning game globals will handle it
    const frames = this.page.frames();
    for (const frame of frames) {
      try {
        await frame.evaluate((code) => {
          if (!window.ReactNativeWebView && typeof window.__gardenHostPostMessage === 'function') {
            window.ReactNativeWebView = {
              postMessage: (msg) => {
                try {
                  window.__gardenHostPostMessage(typeof msg === 'string' ? msg : JSON.stringify(msg));
                } catch {}
              },
            };
          }
          // eslint-disable-next-line no-eval
          (0, eval)(code);
        }, script);
      } catch {
        // Ignore detached or restricted frames
      }
    }

    return resultPromise;
  }

  async clearProfile() {
    if (this.status === 'running' || this.status === 'starting') {
      await this.stop();
    }
    gardenProxy.clearSlotCookies(this.id);
    if (fs.existsSync(this.profileDir)) {
      fs.rmSync(this.profileDir, { recursive: true, force: true });
    }
    this.snapshot = null;
    this.addLog('info', '已清除该槽位独立登录缓存（含代理 Cookie）');
    return this.toSummary();
  }
}

// ---- Pool Registry & Scheme B Reverse Proxy ----

const gardenProxy = createGardenProxy({
  profilesRoot: PROFILES_ROOT,
  getBridgeModules: () => bridgeModules,
});

const slots = new Map(SLOT_DEFS.map((d) => [d.id, new GardenSlot(d.id, d.name)]));

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      if (!data.trim()) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(body));
}

// ---- HTTP Server ----

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  // Scheme B: Same-origin reverse proxy for https://www.wanyiwan.top/*
  if (parsedUrl.pathname.startsWith('/garden-proxy/')) {
    return gardenProxy.handleHttpRequest(req, res);
  }

  const pathname = parsedUrl.pathname.replace(/^\/api\/garden/, '') || '/';

  try {
    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        chromePath: CHROME_PATH,
        chromeExists: fs.existsSync(CHROME_PATH),
        bridgeLoaded: bridgeModules.loaded,
        bridgeError: bridgeModules.error,
        extensionExists: fs.existsSync(EXTENSION_DIR),
        proxyEnabled: true,
        defaultGameUrl: DEFAULT_GAME_URL,
        defaultHomeUrl: DEFAULT_HOME_URL,
      });
    }

    if (req.method === 'POST' && pathname === '/bridge-script/command') {
      const body = await readJsonBody(req);
      if (!body.command) {
        return sendJson(res, 400, { ok: false, error: 'Missing command' });
      }
      if (!bridgeModules.buildCommandDispatchScript) {
        return sendJson(res, 503, { ok: false, error: `桥接执行器未加载: ${bridgeModules.error || 'unknown'}` });
      }
      const requestId = `proxy-cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const code = bridgeModules.buildCommandDispatchScript({
        requestId,
        command: String(body.command),
        params: body.params || {},
      });
      return sendJson(res, 200, { ok: true, requestId, code });
    }

    if (req.method === 'GET' && pathname === '/slots') {
      return sendJson(res, 200, {
        ok: true,
        slots: Array.from(slots.values()).map((s) => s.toSummary()),
      });
    }

    const slotMatch = pathname.match(/^\/slots\/([^/]+)(?:\/([^/]+))?$/);
    if (slotMatch) {
      const slotId = decodeURIComponent(slotMatch[1]);
      const action = slotMatch[2] || '';
      const slot = slots.get(slotId);
      if (!slot) {
        return sendJson(res, 404, { ok: false, error: `Unknown slot: ${slotId}` });
      }

      if (req.method === 'GET' && !action) {
        return sendJson(res, 200, { ok: true, slot: slot.toSummary() });
      }

      if (req.method === 'GET' && action === 'logs') {
        return sendJson(res, 200, { ok: true, logs: slot.logs });
      }

      if (req.method === 'GET' && action === 'screen') {
        const quality = parsedUrl.searchParams.get('quality') || '68';
        const buf = await slot.captureScreen(Number(quality));
        if (!buf) {
          return sendJson(res, 404, { ok: false, error: '实例未运行或暂无画面' });
        }
        res.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(buf);
        return;
      }

      if (req.method === 'POST' && action === 'start') {
        const body = await readJsonBody(req);
        const summary = await slot.start(body);
        return sendJson(res, 200, { ok: true, slot: summary });
      }

      if (req.method === 'POST' && action === 'stop') {
        const summary = await slot.stop();
        return sendJson(res, 200, { ok: true, slot: summary });
      }

      if (req.method === 'POST' && action === 'navigate') {
        const body = await readJsonBody(req);
        const summary = await slot.navigate(body.url, body.renderType);
        return sendJson(res, 200, { ok: true, slot: summary });
      }

      if (req.method === 'POST' && action === 'input') {
        const body = await readJsonBody(req);
        const result = await slot.handleInput(body);
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && action === 'command') {
        const body = await readJsonBody(req);
        if (!body.command) {
          return sendJson(res, 400, { ok: false, error: 'Missing command' });
        }
        const result = await slot.dispatchCommand(String(body.command), body.params || {});
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && action === 'viewport') {
        const body = await readJsonBody(req);
        const summary = await slot.setViewportPreset(String(body.preset || 'phone'));
        return sendJson(res, 200, { ok: true, slot: summary });
      }

      if (req.method === 'POST' && action === 'clear-profile') {
        const summary = await slot.clearProfile();
        return sendJson(res, 200, { ok: true, slot: summary });
      }
    }

    sendJson(res, 404, { ok: false, error: `Not found: ${req.method} ${pathname}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendJson(res, 500, { ok: false, error: message });
  }
});

// Graceful shutdown
async function shutdown() {
  console.log('\n[garden-pool] Shutting down all browser instances...');
  await Promise.all(Array.from(slots.values()).map((s) => s.stop().catch(() => {})));
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Boot
await loadAppClientBridge();
fs.mkdirSync(PROFILES_ROOT, { recursive: true });
server.listen(PORT, HOST, () => {
  console.log(`[garden-pool] Listening on http://${HOST}:${PORT}`);
  console.log(`[garden-pool] Profiles root: ${PROFILES_ROOT}`);
});
