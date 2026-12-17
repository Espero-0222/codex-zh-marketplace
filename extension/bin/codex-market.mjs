#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CdpConnection, listTargets, pickAppPage, sleep } from "../src/cdp.mjs";
import { LOG_PATH, STATE_PATH, isProcessAlive, log, readSettings, runWorker, writeSettings } from "../src/host.mjs";

const SELF = fileURLToPath(import.meta.url);

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  } catch {
    return null;
  }
}

async function cleanupUi(port) {
  if (!port) return false;
  try {
    const targets = await listTargets(port, 800);
    const page = pickAppPage(targets);
    if (!page) return false;
    const cdp = await CdpConnection.connect(page.webSocketDebuggerUrl);
    try {
      await cdp.evaluate(
        `window.__CODEX_MARKET__ && typeof window.__CODEX_MARKET__.unmount === "function" && window.__CODEX_MARKET__.unmount(); "ok"`,
        { timeoutMs: 3000 }
      );
      return true;
    } finally {
      cdp.close();
    }
  } catch {
    return false;
  }
}

async function printStatus() {
  const state = readState();
  if (!state?.hostPid) {
    console.log("codex插件市场扩展：未运行");
    return false;
  }
  const alive = isProcessAlive(state.hostPid);
  let mounted = false;
  if (alive && state.appPort) {
    try {
      const targets = await listTargets(state.appPort, 800);
      const page = pickAppPage(targets);
      if (page) {
        const cdp = await CdpConnection.connect(page.webSocketDebuggerUrl);
        try {
          mounted = Boolean(await cdp.evaluate("!!(window.__CODEX_MARKET__ && window.__CODEX_MARKET__.__mounted)", { timeoutMs: 3000 }));
        } finally {
          cdp.close();
        }
      }
    } catch {
      mounted = false;
    }
  }
  console.log(
    JSON.stringify(
      {
        running: alive,
        hostPid: state.hostPid,
        status: alive ? state.status : "stopped",
        appPort: state.appPort,
        connected: alive && state.status === "connected",
        uiMounted: mounted,
        counts: state.counts || null,
        logPath: LOG_PATH,
      },
      null,
      2
    )
  );
  return alive;
}

async function start() {
  const existing = readState();
  if (existing?.hostPid && isProcessAlive(existing.hostPid)) {
    console.log(`codex插件市场扩展已在运行（PID ${existing.hostPid}）`);
    await printStatus();
    return;
  }
  try {
    fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  } catch {
    // ignore
  }
  const child = spawn(process.execPath, [SELF, "worker"], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
  const deadline = Date.now() + 12000;
  let state = null;
  while (Date.now() < deadline) {
    await sleep(300);
    state = readState();
    if (state?.hostPid === child.pid && (state.status === "connected" || state.status === "waiting-app")) break;
  }
  console.log(`已启动 codex插件市场扩展宿主（PID ${child.pid}）`);
  await printStatus();
}

async function stop() {
  const state = readState();
  if (!state?.hostPid || !isProcessAlive(state.hostPid)) {
    console.log("codex插件市场扩展未运行");
    try {
      fs.rmSync(STATE_PATH, { force: true });
    } catch {
      // ignore
    }
    return;
  }
  const pid = state.hostPid;
  const port = state.appPort;
  try {
    process.kill(pid);
  } catch {
    // ignore
  }
  await sleep(350);
  await cleanupUi(port);
  try {
    fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
    fs.writeFileSync(STATE_PATH, JSON.stringify({ appPort: port || null, status: "stopped", stoppedAt: new Date().toISOString() }, null, 2) + "\n", "utf8");
  } catch {
    // ignore
  }
  console.log("已停止 codex插件市场扩展，并从 Codex 页面移除市场界面");
}

async function restart() {
  await stop();
  await sleep(300);
  await start();
}

async function setEnabled(enabled) {
  writeSettings({ enabled });
  const state = readState();
  if (state?.hostPid && isProcessAlive(state.hostPid) && state.appPort) {
    try {
      const targets = await listTargets(state.appPort, 900);
      const page = pickAppPage(targets);
      if (page) {
        const cdp = await CdpConnection.connect(page.webSocketDebuggerUrl);
        try {
          const applied = await cdp.evaluate(
            `(() => { const api = window.__CODEX_MARKET__; if (api && typeof api.setEnabled === "function") { api.setEnabled(${enabled ? "true" : "false"}); return true; } return false; })()`,
            { timeoutMs: 4000 }
          );
          console.log(
            applied
              ? enabled
                ? "codex插件市场已开启"
                : "codex插件市场已关闭（回到原生插件页面，可在插件页签处重新打开）"
              : "已保存设置；请刷新 Codex 插件页面后生效"
          );
          return;
        } finally {
          cdp.close();
        }
      }
    } catch {
      // ignore and fall through
    }
  }
  console.log(`已保存设置：codex插件市场${enabled ? "开启" : "关闭"}（下次连接 Codex 时生效）`);
}

const command = (process.argv[2] || "status").toLowerCase();
if (command === "worker") {
  runWorker().catch((error) => {
    log(`fatal: ${error?.stack || error}`);
    process.exit(1);
  });
} else if (command === "start") {
  start().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
} else if (command === "stop") {
  stop().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
} else if (command === "restart") {
  restart().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
} else if (command === "enable" || command === "disable") {
  setEnabled(command === "enable").catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
} else if (command === "status") {
  printStatus().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
} else {
  console.log(`codex插件市场扩展

用法：
  codex-market start     启动扩展并注入市场界面
  codex-market stop      停止扩展并移除界面
  codex-market restart   重启扩展并重新注入最新版本
  codex-market enable    在插件页开启市场界面
  codex-market disable   在插件页关闭市场界面（保留“codex插件市场”页签入口）
  codex-market status    查看运行状态
`);
}
