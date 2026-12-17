import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, execFile, execFileSync } from "node:child_process";
import { CdpConnection, listTargets, pickAppPage, sleep } from "./cdp.mjs";
import { buildMarketData, getSkillsRoot, MARKETPLACE_ID, MARKET_TITLE, setPluginEnabledConfig, skillInstallDirName } from "./data.mjs";

const EXTENSION_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MARKET_ROOT = path.resolve(EXTENSION_DIR, "..");
const STATE_DIR = path.join(os.homedir(), ".codex-zh-market");
export const STATE_PATH = path.join(STATE_DIR, "state.json");
export const SETTINGS_PATH = path.join(STATE_DIR, "settings.json");
export const LOG_PATH = path.join(STATE_DIR, "host.log");
const LOC_STATE_PATH = path.join(os.homedir(), ".codex-zh-localization", "state.json");
const BINDING_NAME = "__codexMarketRpc";
const SCRIPT_VERSION = "9";

function ensureStateDir() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
}

export function log(message) {
  try {
    ensureStateDir();
    fs.appendFileSync(LOG_PATH, `[${new Date().toISOString()}] ${message}\n`, "utf8");
  } catch {
    // ignore
  }
}

export function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  } catch {
    return null;
  }
}

function writeState(state) {
  ensureStateDir();
  const tmp = `${STATE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, STATE_PATH);
}

export function readSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));
    return { enabled: raw.enabled !== false };
  } catch {
    return { enabled: true };
  }
}

export function writeSettings(settings) {
  ensureStateDir();
  const next = { enabled: settings?.enabled !== false };
  const tmp = `${SETTINGS_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, SETTINGS_PATH);
  return next;
}

function readLocState() {
  try {
    return JSON.parse(fs.readFileSync(LOC_STATE_PATH, "utf8"));
  } catch {
    return null;
  }
}

export function isProcessAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

function isAppProcessRunning() {
  try {
    const out = execFileSync("tasklist", ["/FI", "IMAGENAME eq ChatGPT.exe", "/NH"], {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return /ChatGPT\.exe/i.test(out);
  } catch {
    return false;
  }
}

function getAppxInstallLocation() {
  try {
    const out = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "(Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation)",
      ],
      { encoding: "utf8", windowsHide: true, timeout: 8000, stdio: ["ignore", "pipe", "ignore"] }
    );
    const line = String(out || "")
      .split(/\r?\n/)
      .map((item) => item.trim())
      .find((item) => item && fs.existsSync(item));
    return line || null;
  } catch {
    return null;
  }
}

function findChatGPTExecutable() {
  const loc = readLocState();
  if (loc?.executable && fs.existsSync(loc.executable)) return loc.executable;
  const appxRoot = getAppxInstallLocation();
  if (appxRoot) {
    const appxExe = path.join(appxRoot, "app", "ChatGPT.exe");
    if (fs.existsSync(appxExe)) return appxExe;
  }
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const appsDir = path.join(pf, "WindowsApps");
  try {
    const dirs = fs
      .readdirSync(appsDir)
      .filter((name) => /^OpenAI\.Codex_/i.test(name))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const exe = path.join(appsDir, dir, "app", "ChatGPT.exe");
      if (fs.existsSync(exe)) return exe;
    }
  } catch {
    // ignore
  }
  return null;
}

function findCodexCli() {
  const loc = readLocState();
  if (loc?.executable) {
    const candidate = path.join(path.dirname(loc.executable), "resources", "codex.exe");
    if (fs.existsSync(candidate)) return candidate;
  }
  const appxRoot = getAppxInstallLocation();
  if (appxRoot) {
    const appxCli = path.join(appxRoot, "app", "resources", "codex.exe");
    if (fs.existsSync(appxCli)) return appxCli;
  }
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const appsDir = path.join(pf, "WindowsApps");
  try {
    const dirs = fs
      .readdirSync(appsDir)
      .filter((name) => /^OpenAI\.Codex_/i.test(name))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = path.join(appsDir, dir, "app", "resources", "codex.exe");
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch {
    // ignore
  }
  return null;
}

function runCodex(args, timeoutMs = 180000) {
  const exe = findCodexCli();
  if (!exe) return Promise.reject(new Error("未找到 Codex CLI 可执行文件"));
  return new Promise((resolve, reject) => {
    execFile(
      exe,
      args,
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (error) {
          const detail = (stderr || stdout || error.message || "").trim().slice(0, 600);
          reject(new Error(detail || "Codex CLI 命令执行失败"));
          return;
        }
        resolve({ stdout: String(stdout || ""), stderr: String(stderr || "") });
      }
    );
  });
}

async function getMcpAuthStatuses() {
  try {
    const { stdout } = await runCodex(["mcp", "list", "--json"], 12000);
    const list = JSON.parse(stdout);
    const result = {};
    for (const item of Array.isArray(list) ? list : []) {
      if (!item || typeof item.name !== "string") continue;
      const raw = String(item.auth_status || "").toLowerCase();
      if (!raw || raw === "unsupported") continue;
      result[item.name] = raw === "o_auth" || raw === "oauth" || raw === "connected" ? "connected" : "not_connected";
    }
    return result;
  } catch {
    return {};
  }
}

async function getMarketData() {
  const data = buildMarketData(MARKET_ROOT);
  const auth = await getMcpAuthStatuses();
  if (Object.keys(auth).length) {
    for (const plugin of data.plugins) {
      if (auth[plugin.name]) plugin.authStatus = auth[plugin.name];
    }
  }
  return data;
}

async function portHasAppPage(port) {
  if (!port) return false;
  try {
    const targets = await listTargets(port, 800);
    return Boolean(pickAppPage(targets));
  } catch {
    return false;
  }
}

async function pickFreePort() {
  const net = await import("node:net");
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function ensureAppPort(state) {
  if (state.appPort && (await portHasAppPage(state.appPort))) return state.appPort;
  const loc = readLocState();
  if (loc?.port && (await portHasAppPage(loc.port))) return loc.port;
  if (isAppProcessRunning()) return null;
  // 与本地化插件同时启动时，先等待其拉起带调试端口的 Codex，避免重复启动应用实例
  for (let i = 0; i < 12; i++) {
    await sleep(500);
    const latest = readLocState();
    if (latest?.port && (await portHasAppPage(latest.port))) return latest.port;
    if (isAppProcessRunning()) return null;
  }
  const exe = findChatGPTExecutable();
  if (!exe) return null;
  const port = await pickFreePort();
  spawn(exe, [`--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1", "--lang=zh-CN"], {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  }).unref();
  log(`launched Codex app on debug port ${port}`);
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await portHasAppPage(port)) return port;
    await sleep(400);
  }
  throw new Error("已启动 Codex，但等待调试端口超时");
}

function escapeForEval(value) {
  return JSON.stringify(value);
}

function buildInjectSource(data) {
  const ui = fs.readFileSync(path.join(EXTENSION_DIR, "src", "inject", "market.js"), "utf8");
  const config = {
    title: MARKET_TITLE,
    marketplaceId: MARKETPLACE_ID,
    version: SCRIPT_VERSION,
    enabled: readSettings().enabled,
  };
  return `(function(){
  window.__CODEX_MARKET_CONFIG__ = ${JSON.stringify(config)};
  window.__CODEX_MARKET_DATA__ = ${JSON.stringify(data)};
  ${ui}
})();`;
}

async function handleRpc(method, params = {}) {
  switch (method) {
    case "getData":
    case "refreshData":
      return getMarketData();
    case "setEnabled": {
      const enabled = params.enabled !== false;
      writeSettings({ enabled });
      log(`setEnabled ${enabled}`);
      return { enabled };
    }
    case "installPlugin": {
      const name = String(params.name || "");
      if (!/^[a-z0-9-]+$/.test(name)) throw new Error("插件名称无效");
      await runCodex(["plugin", "add", `${name}@${MARKETPLACE_ID}`, "--json"]);
      log(`installed plugin ${name}`);
      return { name, installed: true };
    }
    case "uninstallPlugin": {
      const name = String(params.name || "");
      if (!/^[a-z0-9-]+$/.test(name)) throw new Error("插件名称无效");
      await runCodex(["plugin", "remove", `${name}@${MARKETPLACE_ID}`, "--json"]);
      log(`uninstalled plugin ${name}`);
      return { name, installed: false };
    }
    case "setPluginEnabled": {
      const name = String(params.name || "");
      if (!/^[a-z0-9-]+$/.test(name)) throw new Error("插件名称无效");
      const cacheDir = path.join(os.homedir(), ".codex", "plugins", "cache", MARKETPLACE_ID, name);
      if (!fs.existsSync(cacheDir)) throw new Error("该插件尚未安装，请先安装");
      const enabled = params.enabled !== false;
      setPluginEnabledConfig(`${name}@${MARKETPLACE_ID}`, enabled);
      log(`plugin ${name} enabled=${enabled}`);
      return { name, enabled };
    }
    case "installSkill": {
      const id = String(params.id || "");
      const data = buildMarketData(MARKET_ROOT);
      const skill = data.skills.find((item) => item.id === id);
      if (!skill) throw new Error("未找到该 Skill");
      const src = path.resolve(MARKET_ROOT, "plugins", skill.pluginName, skill.relDir);
      const pluginRoot = path.resolve(MARKET_ROOT, "plugins", skill.pluginName);
      if (!src.startsWith(pluginRoot + path.sep) || !fs.existsSync(path.join(src, "SKILL.md"))) {
        throw new Error("Skill 源文件不存在");
      }
      const target = path.join(getSkillsRoot(), skillInstallDirName(skill.pluginName, skill.slug));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.rmSync(target, { recursive: true, force: true });
      fs.cpSync(src, target, { recursive: true, force: true });
      log(`installed skill ${id} -> ${target}`);
      return { id, installed: true, target };
    }
    case "uninstallSkill": {
      const id = String(params.id || "");
      const data = buildMarketData(MARKET_ROOT);
      const skill = data.skills.find((item) => item.id === id);
      if (!skill) throw new Error("未找到该 Skill");
      const target = path.join(getSkillsRoot(), skillInstallDirName(skill.pluginName, skill.slug));
      fs.rmSync(target, { recursive: true, force: true });
      log(`uninstalled skill ${id}`);
      return { id, installed: false };
    }
    case "openExtensionsFolder": {
      const loc = readLocState();
      return { executable: loc?.executable || "" };
    }
    default:
      throw new Error(`未知操作：${method}`);
  }
}

function setupRpc(cdp) {
  cdp.on("Runtime.bindingCalled", (params) => {
    if (params.name !== BINDING_NAME) return;
    let message;
    try {
      message = JSON.parse(params.payload);
    } catch {
      return;
    }
    const id = String(message.id || "");
    log(`rpc ${message.method} (${id})`);
    Promise.resolve()
      .then(() => handleRpc(message.method, message.params || {}))
      .then((result) => ({ ok: true, result }))
      .catch((error) => {
        log(`rpc ${message.method} failed: ${error?.message || error}`);
        return { ok: false, error: error?.message || String(error) };
      })
      .then(async (payload) => {
        try {
          await cdp.evaluate(
            `window.__CODEX_MARKET__ && typeof window.__CODEX_MARKET__.resolve === "function" && window.__CODEX_MARKET__.resolve(${escapeForEval(
              id
            )}, ${escapeForEval(JSON.stringify(payload))})`,
            { timeoutMs: 5000 }
          );
        } catch (error) {
          log(`rpc resolve failed: ${error.message}`);
        }
      });
  });
}

async function injectIntoPage(cdp, data, { registerNewDocument = true } = {}) {
  const source = buildInjectSource(data);
  await cdp.send("Runtime.enable").catch(() => {});
  await cdp.send("Runtime.addBinding", { name: BINDING_NAME }).catch(() => {});
  if (registerNewDocument) {
    await cdp.send("Page.enable").catch(() => {});
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source }).catch(() => {});
  }
  await cdp.evaluate(source, { timeoutMs: 15000 });
}

async function cleanupPage(cdp) {
  try {
    await cdp.evaluate(
      `window.__CODEX_MARKET__ && typeof window.__CODEX_MARKET__.unmount === "function" && window.__CODEX_MARKET__.unmount(); "ok"`,
      { timeoutMs: 3000 }
    );
  } catch {
    // ignore
  }
}

export async function runWorker({ cleanupOnExit = true } = {}) {
  ensureStateDir();
  const existing = readState();
  if (existing?.hostPid && Number(existing.hostPid) !== process.pid && isProcessAlive(Number(existing.hostPid))) {
    log(`another worker (pid ${existing.hostPid}) is already running; exit duplicate pid ${process.pid}`);
    process.exit(0);
  }
  const startedAt = new Date().toISOString();
  const state = { hostPid: process.pid, startedAt, status: "starting", appPort: existing?.appPort || null };
  writeState(state);

  let exiting = false;
  const active = { cdp: null };
  const handleExit = async () => {
    if (exiting) return;
    exiting = true;
    if (cleanupOnExit && active.cdp) await cleanupPage(active.cdp);
    try {
      if (readState()?.hostPid === process.pid) {
        writeState({ ...state, status: "stopped", stoppedAt: new Date().toISOString() });
      }
    } catch {
      // ignore
    }
    process.exit(0);
  };
  process.on("SIGINT", handleExit);
  process.on("SIGTERM", handleExit);
  process.on("SIGBREAK", handleExit);

  while (!exiting) {
    try {
      const port = await ensureAppPort(state);
      if (!port) {
        state.status = "waiting-app";
        state.appPort = null;
        writeState(state);
        await sleep(2000);
        continue;
      }
      state.appPort = port;
      const targets = await listTargets(port, 1500);
      const page = pickAppPage(targets);
      if (!page) {
        await sleep(1000);
        continue;
      }
      const cdp = await CdpConnection.connect(page.webSocketDebuggerUrl);
      active.cdp = cdp;
      let closed = false;
      cdp.on("close", () => {
        closed = true;
      });
      setupRpc(cdp);
      const data = await getMarketData();
      await injectIntoPage(cdp, data);
      log(`injected into ${page.url} (port ${port})`);
      state.status = "connected";
      state.targetUrl = page.url;
      state.targetTitle = page.title || "";
      state.connectedAt = new Date().toISOString();
      state.counts = data.counts;
      writeState(state);

      while (!closed && !exiting) {
        await sleep(2000);
        if (closed || exiting) break;
        try {
          const version = await cdp.evaluate("window.__CODEX_MARKET__ && window.__CODEX_MARKET__.__version", {
            timeoutMs: 3000,
          });
          if (version !== SCRIPT_VERSION) {
            await cdp.send("Runtime.addBinding", { name: BINDING_NAME }).catch(() => {});
            await cdp.evaluate(buildInjectSource(await getMarketData()), { timeoutMs: 15000 });
            log("re-injected page");
          }
        } catch (error) {
          log(`monitor error: ${error.message}`);
        }
      }
      if (active.cdp === cdp) active.cdp = null;
      cdp.close();
      if (!exiting) {
        state.status = "reconnecting";
        writeState(state);
        await sleep(800);
      }
    } catch (error) {
      log(`worker loop error: ${error.message}`);
      state.status = "retrying";
      state.lastError = error.message;
      writeState(state);
      await sleep(2000);
    }
  }
}
