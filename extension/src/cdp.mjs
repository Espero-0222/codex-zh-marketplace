export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CdpConnection {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = new Map();
    this.closed = false;
  }

  static async connect(wsUrl, timeoutMs = 6000) {
    const connection = new CdpConnection(wsUrl);
    await connection.open(timeoutMs);
    return connection;
  }

  open(timeoutMs) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error("连接 CDP WebSocket 超时"));
        }
      }, timeoutMs);
      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        if (settled) return;
        settled = true;
        reject(new Error("连接 CDP WebSocket 失败"));
      };
      ws.onclose = () => {
        this.closed = true;
        for (const [, pending] of this.pending) {
          clearTimeout(pending.timer);
          pending.reject(new Error("CDP 连接已关闭"));
        }
        this.pending.clear();
        for (const handler of this.handlers.get("close") || []) {
          try {
            handler();
          } catch {
            // ignore
          }
        }
      };
      ws.onmessage = (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message.id && this.pending.has(message.id)) {
          const pending = this.pending.get(message.id);
          this.pending.delete(message.id);
          clearTimeout(pending.timer);
          if (message.error) {
            pending.reject(new Error(`${pending.method}: ${message.error.message || JSON.stringify(message.error)}`));
          } else {
            pending.resolve(message.result);
          }
          return;
        }
        if (message.method) {
          for (const handler of this.handlers.get(message.method) || []) {
            try {
              handler(message.params);
            } catch {
              // ignore
            }
          }
        }
      };
    });
  }

  on(event, handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(handler);
  }

  send(method, params = {}, timeoutMs = 15000) {
    if (this.closed || !this.ws || this.ws.readyState !== 1) {
      return Promise.reject(new Error(`CDP 未连接，无法调用 ${method}`));
    }
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 调用超时：${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, method, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, { awaitPromise = true, returnByValue = true, timeoutMs = 15000 } = {}) {
    const result = await this.send("Runtime.evaluate", { expression, awaitPromise, returnByValue }, timeoutMs);
    if (result.exceptionDetails) {
      const description =
        result.exceptionDetails.exception?.description || result.exceptionDetails.text || "Runtime.evaluate exception";
      throw new Error(description);
    }
    return result.result?.value;
  }

  close() {
    this.closed = true;
    try {
      if (this.ws) this.ws.close();
    } catch {
      // ignore
    }
  }
}

export async function listTargets(port, timeoutMs = 1500) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`CDP /json/list 返回 ${response.status}`);
  const targets = await response.json();
  return Array.isArray(targets) ? targets : [];
}

export function pickAppPage(targets) {
  const pages = (targets || []).filter((target) => target.type === "page" && target.webSocketDebuggerUrl);
  return (
    pages.find((target) => /\/index\.html(?:[?#]|$)/i.test(target.url)) ||
    pages.find((target) => /^app:\/\//i.test(target.url)) ||
    pages.find((target) => /^file:\/\//i.test(target.url)) ||
    pages[0] ||
    null
  );
}
