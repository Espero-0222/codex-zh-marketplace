(function () {
  const CONFIG = window.__CODEX_MARKET_CONFIG__ || { title: "codex插件市场", version: "5" };
  if (
    window.__CODEX_MARKET__ &&
    window.__CODEX_MARKET__.__mounted &&
    window.__CODEX_MARKET__.__version === String(CONFIG.version)
  ) {
    return;
  }
  if (window.__CODEX_MARKET__ && typeof window.__CODEX_MARKET__.unmount === "function") {
    try {
      window.__CODEX_MARKET__.unmount();
    } catch {
      // ignore
    }
  }

  function boot() {
    const initial = window.__CODEX_MARKET_DATA__ || {
      plugins: [],
      skills: [],
      categories: [],
      installedPlugins: [],
      installedSkills: [],
      counts: { plugins: 0, skills: 0 },
    };
    let data = initial;
    let installedPlugins = new Set(data.installedPlugins || []);
    let enabledPlugins = new Set(
      Array.isArray(data.enabledPlugins) ? data.enabledPlugins : data.installedPlugins || []
    );
    let installedSkills = new Set(data.installedSkills || []);
    let enabled = CONFIG.enabled !== false;
    const FAV_KEY = "codex-market-favorites-v1";
    let favorites = new Set();
    try {
      const raw = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
      if (Array.isArray(raw)) favorites = new Set(raw);
    } catch {
      favorites = new Set();
    }
    function saveFavorites() {
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(favorites)));
      } catch {
        // ignore
      }
    }

    const state = {
      tab: "plugins",
      query: "",
      category: "",
      status: "",
      sort: "fav_desc",
      page: 1,
      PAGE: 36,
    };

    const pending = new Map();
    let rpcSeq = 0;
    function rpc(method, params) {
      return new Promise((resolve, reject) => {
        const id = "r" + ++rpcSeq;
        const timer = setTimeout(() => {
          if (pending.delete(id)) reject(new Error("操作超时，请确认插件市场扩展宿主正在运行"));
        }, 180000);
        pending.set(id, { resolve, reject, timer });
        if (typeof window.__codexMarketRpc !== "function") {
          clearTimeout(timer);
          pending.delete(id);
          reject(new Error("扩展宿主未连接，请运行 codex-market start"));
          return;
        }
        try {
          window.__codexMarketRpc(JSON.stringify({ id, method, params: params || {} }));
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    }
    function resolveRpc(id, payloadJson) {
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      clearTimeout(entry.timer);
      let message;
      try {
        message = JSON.parse(payloadJson);
      } catch {
        message = { ok: false, error: "响应解析失败" };
      }
      if (message.ok) entry.resolve(message.result);
      else entry.reject(new Error(message.error || "操作失败"));
    }

    const esc = (value) =>
      String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    const safeColor = (value) => (/^#[0-9a-f]{3,8}$/i.test(value || "") ? value : "#4f46e5");
    const fmtNum = (value) => {
      const num = Number(value) || 0;
      if (num >= 10000) return (num / 10000).toFixed(1).replace(/\.0$/, "") + "万";
      return num.toLocaleString("zh-CN");
    };

    const STAR_SVG =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4 6.2 20.5l1.1-6.5L2.6 9.4l6.5-.9z"/></svg>';
    const SEARCH_SVG =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>';
    const MARKET_SVG =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9"></path><path d="M4 9v10a1 1 0 001 1h14a1 1 0 001-1V9"></path><path d="M9 20v-6h6v6"></path><path d="M3 9h18"></path></svg>';
    const REFRESH_SVG =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20 11a8 8 0 10-2.3 6.3"></path><path d="M20 4v7h-7"></path></svg>';

    const style = `
      .root * { box-sizing: border-box; }
      .root {
        --bg:#ffffff; --bg2:#ffffff; --card:#ffffff; --text:#1a1c1f; --muted:#6c7077;
        --border:rgba(26,28,31,.12); --border-strong:rgba(26,28,31,.2); --soft:rgba(26,28,31,.055);
        --soft2:rgba(26,28,31,.09); --accent:#1a1c1f; --accent-hover:#30343a; --accent-fg:#ffffff;
        --ok:#0f7b4a; --ok-bg:rgba(15,123,74,.09); --danger:#c62828; --star:#d97706;
        --shadow:0 2px 10px rgba(15,23,42,.06), 0 1px 2px rgba(15,23,42,.04);
        --shadow-hover:0 6px 20px rgba(15,23,42,.09), 0 1px 3px rgba(15,23,42,.05);
        position:relative; width:100%; height:100%; display:flex; flex-direction:column; overflow:hidden;
        background:var(--bg); color:var(--text); font-size:13px; line-height:1.5;
        font-family:-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
      }
      .root.dark {
        --bg:#17191c; --bg2:#17191c; --card:#1f2226; --text:#f2f3f5; --muted:#9aa0a7;
        --border:rgba(255,255,255,.11); --border-strong:rgba(255,255,255,.2); --soft:rgba(255,255,255,.075);
        --soft2:rgba(255,255,255,.13); --accent:#f2f3f5; --accent-hover:#ffffff; --accent-fg:#17191c;
        --ok:#4ade80; --ok-bg:rgba(74,222,128,.12); --danger:#f87171; --star:#fbbf24;
        --shadow:0 4px 14px rgba(0,0,0,.28); --shadow-hover:0 8px 24px rgba(0,0,0,.4);
      }
      button, input, select { font: inherit; }
      .header { flex:0 0 auto; background:var(--bg); padding-top:22px; }
      .header-inner { max-width:1080px; margin:0 auto; padding:0 36px 14px; display:flex; align-items:center; gap:18px; }
      .brand { display:flex; align-items:center; gap:11px; min-width:230px; }
      .brand-icon {
        width:38px; height:38px; border-radius:11px; display:flex; align-items:center; justify-content:center;
        background:var(--accent); color:var(--accent-fg); flex:0 0 auto;
      }
      .brand h1 { margin:0; font-size:23px; font-weight:600; letter-spacing:-.2px; line-height:1.25; }
      .brand p { margin:1px 0 0; font-size:12px; color:var(--muted); }
      .seg { display:flex; padding:3px; gap:2px; background:var(--soft); border-radius:999px; margin:0 auto; }
      .seg-btn {
        border:0; background:transparent; color:var(--muted); padding:6px 16px; border-radius:999px;
        cursor:pointer; font-size:13px; font-weight:500; display:flex; align-items:center; gap:7px; transition:.15s;
        white-space:nowrap;
      }
      .seg-btn:hover { color:var(--text); }
      .seg-btn.active { background:var(--card); color:var(--text); box-shadow:0 1px 3px rgba(15,23,42,.12); }
      .root.dark .seg-btn.active { background:#2b2f34; }
      .seg-btn .pill { font-size:11px; font-weight:600; padding:1px 7px; border-radius:999px; background:var(--soft2); color:var(--muted); }
      .seg-btn.active .pill { background:var(--soft2); color:var(--text); }
      .header-actions { display:flex; align-items:center; gap:8px; }
      .icon-btn {
        width:34px; height:34px; border-radius:999px; border:1px solid var(--border); background:var(--card);
        color:var(--muted); cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:18px;
        transition:.15s;
      }
      .icon-btn:hover { color:var(--text); background:var(--soft); }
      .header-btn {
        height:34px; padding:0 13px; border-radius:999px; border:1px solid var(--border); background:var(--card);
        color:var(--muted); cursor:pointer; font-size:12.5px; font-weight:500; transition:.15s;
      }
      .header-btn:hover { color:var(--text); background:var(--soft); border-color:var(--border-strong); }
      .body { flex:1; overflow-y:auto; background:var(--bg); scrollbar-width:thin; }
      .body::-webkit-scrollbar { width:10px; }
      .body::-webkit-scrollbar-thumb { background:var(--soft2); border-radius:999px; border:2px solid var(--bg); }
      .page-inner { max-width:1080px; margin:0 auto; padding:4px 36px 56px; }
      .hero { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; margin:2px 0 14px; }
      .hero-title { font-size:18px; font-weight:600; letter-spacing:-.1px; }
      .hero-sub { color:var(--muted); font-size:12.5px; margin-top:3px; }
      .stats { display:flex; gap:8px; flex-wrap:wrap; }
      .stat {
        border:1px solid var(--border); background:transparent; border-radius:999px; padding:4px 11px;
        font-size:12px; color:var(--muted); white-space:nowrap;
      }
      .stat b { color:var(--text); font-weight:600; }
      .filters { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:10px; }
      .search-wrap { position:relative; flex:1 1 240px; min-width:210px; }
      .search-wrap svg { position:absolute; left:12px; top:50%; transform:translateY(-50%); color:var(--muted); }
      .search-wrap input {
        width:100%; height:34px; border:1px solid var(--border); background:var(--card); color:var(--text);
        border-radius:999px; padding:0 14px 0 34px; outline:none; font-size:13px;
      }
      .search-wrap input::placeholder { color:var(--muted); opacity:.85; }
      .search-wrap input:focus { border-color:var(--border-strong); box-shadow:0 0 0 3px var(--soft); }
      select {
        height:34px; border:1px solid var(--border); background:var(--card); color:var(--text); border-radius:999px;
        padding:0 28px 0 13px; font-size:12.5px; outline:none; cursor:pointer; min-width:112px;
      }
      select:focus { border-color:var(--border-strong); box-shadow:0 0 0 3px var(--soft); }
      .result-line { display:flex; justify-content:space-between; align-items:center; gap:12px; margin:0 2px 12px; font-size:12px; color:var(--muted); }
      .grid { display:grid; gap:12px; grid-template-columns:repeat(auto-fill, minmax(255px, 1fr)); align-content:start; }
      .grid.skills { grid-template-columns:repeat(auto-fill, minmax(250px, 1fr)); }
      .card {
        background:var(--card); border:1px solid var(--border); border-radius:13px; padding:13px 14px;
        display:flex; flex-direction:column; gap:9px; min-width:0; transition:border-color .15s, box-shadow .15s, transform .15s;
      }
      .card:hover { border-color:var(--border-strong); box-shadow:var(--shadow-hover); transform:translateY(-1px); }
      .card-head { display:flex; align-items:flex-start; gap:10px; min-width:0; }
      .app-icon {
        width:38px; height:38px; border-radius:10px; color:#fff; font-weight:700; font-size:16px; flex:0 0 auto;
        display:flex; align-items:center; justify-content:center; letter-spacing:-.4px;
      }
      .app-icon.skill { width:34px; height:34px; border-radius:9px; font-size:14px; }
      .title-wrap { flex:1; min-width:0; }
      .title { font-weight:600; font-size:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .sub { color:var(--muted); font-size:11.5px; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .badge {
        font-size:11px; font-weight:500; color:var(--muted); background:var(--soft); border-radius:999px;
        padding:2px 8px; white-space:nowrap; flex:0 0 auto;
      }
      .desc {
        color:var(--muted); font-size:12.5px; line-height:1.55; display:-webkit-box; -webkit-line-clamp:3;
        -webkit-box-orient:vertical; overflow:hidden; min-height:38px; flex:1;
      }
      .card-foot { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      .fav-btn {
        border:1px solid var(--border); background:var(--card); color:var(--muted); border-radius:999px;
        padding:3px 9px; font-size:11.5px; display:flex; align-items:center; gap:5px; cursor:pointer; transition:.15s;
      }
      .fav-btn svg { color:var(--muted); opacity:.45; transition:.15s; }
      .fav-btn:hover { border-color:var(--border-strong); color:var(--text); }
      .fav-btn.on { color:#b45309; border-color:rgba(217,119,6,.38); background:rgba(217,119,6,.08); }
      .fav-btn.on svg { color:var(--star); opacity:1; }
      .root.dark .fav-btn.on { color:#fcd34d; background:rgba(251,191,36,.12); }
      .meta { font-size:11.5px; color:var(--muted); white-space:nowrap; }
      .actions { margin-left:auto; display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end; }
      .btn {
        border:1px solid transparent; border-radius:999px; padding:5px 13px; font-size:12px; font-weight:500;
        cursor:pointer; transition:.15s; white-space:nowrap; display:inline-flex; align-items:center; gap:5px; line-height:1.4;
      }
      .btn:disabled { opacity:.55; cursor:default; }
      .btn-primary { background:var(--accent); color:var(--accent-fg); }
      .btn-primary:hover:not(:disabled) { background:var(--accent-hover); }
      .btn-ghost { background:var(--card); border-color:var(--border); color:var(--text); }
      .btn-ghost:hover:not(:disabled) { background:var(--soft); border-color:var(--border-strong); }
      .btn-danger { background:transparent; border-color:var(--border); color:var(--danger); }
      .btn-danger:hover:not(:disabled) { background:rgba(198,40,40,.07); border-color:rgba(198,40,40,.32); }
      .btn-sm { padding:4px 11px; }
      .installed {
        font-size:11px; font-weight:600; color:var(--ok); background:var(--ok-bg); border-radius:999px; padding:4px 9px;
        display:inline-flex; align-items:center; gap:5px; white-space:nowrap;
      }
      .installed::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--ok); }
      .installed.off { color:var(--muted); background:var(--soft); }
      .installed.off::before { background:var(--muted); }
      .switch {
        position:relative; width:36px; height:20px; padding:0; border:0; border-radius:999px; background:#cfd3d9;
        cursor:pointer; flex:0 0 auto; transition:background .18s; vertical-align:middle;
      }
      .switch.on { background:#2f7cf6; }
      .switch:disabled { opacity:.6; cursor:default; }
      .switch-knob {
        position:absolute; top:2px; left:2px; width:16px; height:16px; border-radius:50%; background:#fff;
        box-shadow:0 1px 2px rgba(15,23,42,.3); transition:transform .18s;
      }
      .switch.on .switch-knob { transform:translateX(16px); }
      .root.dark .switch { background:#4b5563; }
      .root.dark .switch.on { background:#3b82f6; }
      .empty { grid-column:1/-1; text-align:center; color:var(--muted); padding:64px 20px; font-size:13px; }
      .more-wrap { display:flex; justify-content:center; padding:20px 0 4px; }
      .more {
        border:1px solid var(--border); background:var(--card); color:var(--text); border-radius:999px;
        padding:7px 18px; font-size:12.5px; font-weight:500; cursor:pointer;
      }
      .more:hover { background:var(--soft); border-color:var(--border-strong); }
      .toast {
        position:absolute; left:50%; bottom:24px; transform:translate(-50%, 14px); opacity:0; pointer-events:none;
        background:var(--accent); color:var(--accent-fg); font-size:12.5px; padding:9px 15px; border-radius:999px;
        box-shadow:0 10px 30px rgba(0,0,0,.22); transition:.2s; max-width:min(520px, 80vw); text-align:center; z-index:5;
      }
      .toast.show { opacity:1; transform:translate(-50%, 0); }
      .toast.error { background:#b91c1c; color:#fff; }
    `;

    const hostEl = document.createElement("div");
    hostEl.id = "codex-market-root";
    hostEl.style.cssText = "position:fixed;display:none;z-index:15;overflow:hidden;background:#ffffff;";
    document.body.appendChild(hostEl);
    const shadow = hostEl.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>${style}</style>
      <div class="root" id="root">
        <header class="header">
          <div class="header-inner">
            <div class="brand">
              <div class="brand-icon">${MARKET_SVG}</div>
              <div>
                <h1>codex插件市场</h1>
                <p>插件与 Skill 一站式浏览、筛选与下载</p>
              </div>
            </div>
            <div class="seg" role="tablist" aria-label="市场分类">
              <button class="seg-btn active" type="button" role="tab" data-act="tab" data-tab="plugins">插件 <span class="pill" id="count-plugins">0</span></button>
              <button class="seg-btn" type="button" role="tab" data-act="tab" data-tab="skills">Skill <span class="pill" id="count-skills">0</span></button>
            </div>
            <div class="header-actions">
              <button class="header-btn" type="button" data-act="manage" title="管理已安装的插件">管理</button>
              <button class="header-btn" type="button" data-act="disable" title="关闭插件市场界面">关闭市场</button>
              <button class="icon-btn" type="button" data-act="refresh" title="刷新市场和安装状态">${REFRESH_SVG}</button>
            </div>
          </div>
        </header>
        <div class="body" id="body">
          <div class="page-inner">
            <div class="hero">
              <div>
                <div class="hero-title" id="hero-title">发现适合你的 Codex 插件</div>
                <div class="hero-sub" id="hero-sub">中文名称与简介 · 一键安装到 Codex</div>
              </div>
              <div class="stats" id="stats"></div>
            </div>
            <div class="filters">
              <div class="search-wrap">${SEARCH_SVG}<input id="search" type="search" autocomplete="off" placeholder="搜索插件名称、简介或分类" /></div>
              <select id="category" title="按类别筛选"><option value="">全部类别</option></select>
              <select id="status" title="按安装状态筛选">
                <option value="">全部状态</option>
                <option value="installed">已安装</option>
                <option value="uninstalled">未安装</option>
              </select>
              <select id="sort" title="排序方式">
                <option value="fav_desc">收藏人数：从高到低</option>
                <option value="fav_asc">收藏人数：从低到高</option>
                <option value="name_asc">名称：A → Z</option>
                <option value="name_desc">名称：Z → A</option>
                <option value="category">按类别分组</option>
              </select>
            </div>
            <div class="result-line"><span id="result-count"></span><span>点击星标可收藏 · 收藏人数参与排序</span></div>
            <div class="grid" id="grid"></div>
            <div class="more-wrap"><button class="more" type="button" data-act="more" id="load-more">加载更多</button></div>
          </div>
        </div>
        <div class="toast" id="toast"></div>
      </div>
    `;

    const rootEl = shadow.getElementById("root");
    const bodyEl = shadow.getElementById("body");
    const gridEl = shadow.getElementById("grid");
    const searchEl = shadow.getElementById("search");
    const categoryEl = shadow.getElementById("category");
    const statusEl = shadow.getElementById("status");
    const sortEl = shadow.getElementById("sort");
    const toastEl = shadow.getElementById("toast");
    const moreEl = shadow.getElementById("load-more");
    const resultCountEl = shadow.getElementById("result-count");
    const statsEl = shadow.getElementById("stats");
    const heroTitleEl = shadow.getElementById("hero-title");
    const heroSubEl = shadow.getElementById("hero-sub");
    const countPluginsEl = shadow.getElementById("count-plugins");
    const countSkillsEl = shadow.getElementById("count-skills");

    let toastTimer = null;
    function toast(message, isError) {
      toastEl.textContent = message;
      toastEl.className = "toast show" + (isError ? " error" : "");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toastEl.className = "toast";
      }, 2600);
    }

    function luminance(el) {
      try {
        const bg = getComputedStyle(el).backgroundColor;
        const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
        if (!match) return null;
        if (match[4] !== undefined && Number(match[4]) < 0.1) return null;
        return (0.299 * Number(match[1]) + 0.587 * Number(match[2]) + 0.114 * Number(match[3])) / 255;
      } catch {
        return null;
      }
    }
    function detectDark(main) {
      let lum = main ? luminance(main) : null;
      if (lum == null) lum = luminance(document.querySelector("main") || document.body);
      if (lum == null) lum = luminance(document.documentElement);
      if (lum != null) return lum < 0.5;
      return Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    }

    function hasBrowseDirectoryButton(main) {
      return Array.from(main.querySelectorAll("button,a")).some((el) => (el.innerText || "").trim() === "浏览目录");
    }

    function findManageMain() {
      const main = document.querySelector("main");
      if (!main || !document.body.contains(main)) return null;
      const rect = main.getBoundingClientRect();
      if (rect.width < 320 || rect.height < 260) return null;
      const text = main.innerText || "";
      if (!/(管理插件|Manage plugins)/.test(text)) return null;
      return hasBrowseDirectoryButton(main) ? main : null;
    }

    function findPluginMain() {
      const main = document.querySelector("main");
      if (!main || !document.body.contains(main)) return null;
      const rect = main.getBoundingClientRect();
      if (rect.width < 320 || rect.height < 260) return null;
      if (hasBrowseDirectoryButton(main)) return null;
      const inputs = main.querySelectorAll("input");
      for (const input of inputs) {
        const placeholder = input.getAttribute("placeholder") || "";
        if (/搜索插件|Search plugins/i.test(placeholder)) return main;
      }
      const text = main.innerText || "";
      const buttons = main.querySelectorAll("button");
      for (const button of buttons) {
        const label = (button.innerText || "").trim();
        if ((label === "技能" || label === "Skills") && /(管理插件|Manage plugins)/.test(text)) return main;
      }
      return null;
    }

    function hideNativeMarketSection(main) {
      for (const heading of main.querySelectorAll("h2")) {
        const text = (heading.innerText || "").replace(/\s+/g, " ").trim();
        if (!/^codex插件市场/.test(text)) continue;
        const section = heading.closest("section");
        if (section && section.style.display !== "none") section.style.display = "none";
      }
    }

    let resizeObserver = null;
    let observedMain = null;
    let lastVisible = false;
    const MANAGE_ROW_ID = "codex-plugin-market-manage-row";

    function removeManageRow() {
      const row = document.getElementById(MANAGE_ROW_ID);
      if (row) row.remove();
    }

    function buildManageSwitch(onToggle) {
      const checked = enabled;
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "switch");
      button.setAttribute("aria-checked", checked ? "true" : "false");
      button.setAttribute("aria-label", "切换 codex插件市场 启用状态");
      button.setAttribute("data-codex-market-switch", "1");
      button.className = "inline-flex items-center text-sm focus-visible:outline-none cursor-interaction";
      button.style.cssText = "padding:0;border:0;background:transparent;";
      button.innerHTML = `<span aria-hidden="true" style="position:relative;display:inline-flex;align-items:center;width:32px;height:20px;border-radius:999px;background:${
        checked ? "#2f7cf6" : "#cfd3d9"
      };transition:background .18s"><span style="position:absolute;left:${
        checked ? "14px" : "2px"
      };width:16px;height:16px;border-radius:999px;background:#fff;box-shadow:0 1px 2px rgba(15,23,42,.28);transition:left .18s"></span></span>`;
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      });
      return button;
    }

    function updateManageRow(row) {
      const sw = row.querySelector('[data-codex-market-switch="1"]');
      if (!sw) return;
      const checked = sw.getAttribute("aria-checked") === "true";
      if (checked !== enabled) {
        sw.replaceWith(buildManageSwitch(() => setEnabled(!enabled, { persist: true })));
      }
    }

    function ensureManageRow(main) {
      const existing = document.getElementById(MANAGE_ROW_ID);
      if (existing && existing.isConnected && main.contains(existing)) {
        updateManageRow(existing);
        return;
      }
      if (existing) existing.remove();
      const templateNames = ["Browser", "Computer Use", "Visualize"];
      let leaf = null;
      for (const name of templateNames) {
        leaf = Array.from(main.querySelectorAll("*")).find(
          (el) => el.children.length === 0 && (el.innerText || "").trim() === name
        );
        if (leaf) break;
      }
      if (!leaf) return;
      let templateRow = leaf;
      while (templateRow && !String(templateRow.className).includes("grid-cols-[minmax")) {
        templateRow = templateRow.parentElement;
      }
      if (!templateRow || !templateRow.parentElement) return;

      const row = templateRow.cloneNode(true);
      row.id = MANAGE_ROW_ID;
      for (const el of Array.from(row.querySelectorAll("*"))) {
        if (el.children.length !== 0) continue;
        const text = (el.textContent || "").trim();
        if (templateNames.includes(text)) el.textContent = "codex插件市场";
        else if (
          text === "Control the in-app browser" ||
          text === "Control Windows apps" ||
          text === "Create interactive visuals"
        ) {
          el.textContent = "浏览、搜索和下载 Codex 插件与 Skill，支持中文显示与一键开关";
        }
      }
      const badgeLeaf = Array.from(row.querySelectorAll("*")).find(
        (el) => el.children.length === 0 && (el.textContent || "").trim() === "在此情境下不可用"
      );
      if (badgeLeaf) {
        let target = badgeLeaf;
        while (
          target.parentElement &&
          target.parentElement !== row &&
          (target.parentElement.innerText || "").trim() === "在此情境下不可用" &&
          target.parentElement.children.length === 1
        ) {
          target = target.parentElement;
        }
        target.remove();
      }
      const img = row.querySelector("img");
      if (img && img.parentElement) {
        img.parentElement.innerHTML = `<svg viewBox="0 0 36 36" style="width:100%;height:100%;display:block" aria-hidden="true"><rect width="36" height="36" rx="6" fill="#1a1c1f"></rect><g transform="translate(8 8) scale(0.8333)" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"></path><path d="M4 9v10a1 1 0 001 1h14a1 1 0 001-1V9"></path><path d="M9 20v-6h6v6"></path><path d="M3 9h18"></path></g></svg>`;
      }
      const anchor = row.querySelector("a");
      if (anchor) {
        anchor.removeAttribute("href");
        anchor.setAttribute("role", "button");
        anchor.setAttribute("aria-label", "打开 codex插件市场");
        anchor.style.cursor = "pointer";
        anchor.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          openMarketFromManage();
        });
      }
      const oldSwitch = row.querySelector('[role="switch"]');
      const newSwitch = buildManageSwitch(() => setEnabled(!enabled, { persist: true }));
      if (oldSwitch) oldSwitch.replaceWith(newSwitch);
      else {
        const switchHost = row.querySelector("div.flex.shrink-0");
        if (switchHost) switchHost.appendChild(newSwitch);
      }
      templateRow.parentElement.appendChild(row);
    }

    function openManagePage() {
      const main = document.querySelector("main");
      if (!main) return;
      const manage = Array.from(main.querySelectorAll("button,a")).find(
        (el) => (el.innerText || "").trim() === "管理"
      );
      if (manage) manage.click();
    }

    async function openMarketFromManage() {
      if (!enabled) await setEnabled(true, { persist: true });
      const main = document.querySelector("main");
      if (!main) return;
      const browse = Array.from(main.querySelectorAll("button,a")).find(
        (el) => (el.innerText || "").trim() === "浏览目录"
      );
      if (browse) browse.click();
    }

    function syncPage() {
      const manageMain = findManageMain();
      if (manageMain) {
        if (hostEl.style.display !== "none") hostEl.style.display = "none";
        lastVisible = false;
        hideNativeMarketSection(manageMain);
        ensureManageRow(manageMain);
        return;
      }
      removeManageRow();
      const main = findPluginMain();
      if (!main) {
        if (hostEl.style.display !== "none") hostEl.style.display = "none";
        lastVisible = false;
        return;
      }
      hideNativeMarketSection(main);
      if (!enabled) {
        if (hostEl.style.display !== "none") hostEl.style.display = "none";
        lastVisible = false;
        return;
      }
      const rect = main.getBoundingClientRect();
      hostEl.style.left = Math.round(rect.left) + "px";
      hostEl.style.top = Math.round(rect.top) + "px";
      hostEl.style.width = Math.round(rect.width) + "px";
      hostEl.style.height = Math.round(rect.height) + "px";
      if (hostEl.style.display !== "block") hostEl.style.display = "block";
      const dark = detectDark(main);
      rootEl.classList.toggle("dark", dark);
      hostEl.style.background = dark ? "#17191c" : "#ffffff";
      if (observedMain !== main) {
        observedMain = main;
        try {
          if (resizeObserver) resizeObserver.disconnect();
          resizeObserver = new ResizeObserver(() => syncPage());
          resizeObserver.observe(main);
        } catch {
          // ignore
        }
      }
      if (!lastVisible) {
        lastVisible = true;
        renderGrid();
        refreshFromHost(false);
      }
    }

    async function setEnabled(next, options) {
      const persist = !options || options.persist !== false;
      const prev = enabled;
      enabled = next !== false;
      if (persist && enabled !== prev) {
        try {
          await rpc("setEnabled", { enabled });
        } catch (error) {
          // 宿主不可用时仍更新当前界面状态
        }
      }
      syncPage();
      if (enabled && !prev) {
        renderGrid();
        toast("codex插件市场已开启");
      }
    }

    function fillCategories() {
      const prev = state.category;
      const options = ['<option value="">全部类别</option>'];
      const seen = new Set();
      for (const cat of data.categories || []) {
        if (!cat || !cat.value || seen.has(cat.value)) continue;
        seen.add(cat.value);
        options.push(`<option value="${esc(cat.value)}">${esc(cat.label)}</option>`);
      }
      if (!seen.size) {
        for (const item of [...data.plugins, ...data.skills]) {
          if (!item.category || seen.has(item.category)) continue;
          seen.add(item.category);
          options.push(`<option value="${esc(item.category)}">${esc(item.categoryZh || item.category)}</option>`);
        }
      }
      categoryEl.innerHTML = options.join("");
      if (seen.has(prev)) categoryEl.value = prev;
      else {
        state.category = "";
        categoryEl.value = "";
      }
    }

    function favKey(kind, id) {
      return kind + ":" + id;
    }
    function favCount(item, kind, id) {
      return item.favorites + (favorites.has(favKey(kind, id)) ? 1 : 0);
    }
    function skillAvailable(skill) {
      return installedSkills.has(skill.id) || (installedPlugins.has(skill.pluginName) && enabledPlugins.has(skill.pluginName));
    }

    function getFiltered() {
      const q = state.query.trim().toLowerCase();
      const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
      const isPlugin = state.tab === "plugins";
      const source = isPlugin ? data.plugins : data.skills;
      const list = [];
      for (const item of source) {
        if (state.category && item.category !== state.category) continue;
        const installed = isPlugin ? installedPlugins.has(item.name) : skillAvailable(item);
        if (state.status === "installed" && !installed) continue;
        if (state.status === "uninstalled" && installed) continue;
        if (tokens.length) {
          const haystack = isPlugin
            ? [item.name, item.displayName, item.shortDescription, item.longDescription, item.categoryZh, item.developerName]
            : [item.id, item.slug, item.name, item.desc, item.pluginName, item.pluginDisplayName, item.categoryZh];
          const text = haystack.filter(Boolean).join(" ").toLowerCase();
          if (!tokens.every((token) => text.includes(token))) continue;
        }
        list.push(item);
      }
      const kind = isPlugin ? "plugin" : "skill";
      const countOf = (item) => favCount(item, kind, isPlugin ? item.name : item.id);
      const nameOf = (item) => (isPlugin ? item.displayName : item.name) || "";
      if (state.sort === "fav_desc") list.sort((a, b) => countOf(b) - countOf(a) || nameOf(a).localeCompare(nameOf(b), "zh-CN"));
      else if (state.sort === "fav_asc") list.sort((a, b) => countOf(a) - countOf(b) || nameOf(a).localeCompare(nameOf(b), "zh-CN"));
      else if (state.sort === "name_asc") list.sort((a, b) => nameOf(a).localeCompare(nameOf(b), "zh-CN"));
      else if (state.sort === "name_desc") list.sort((a, b) => nameOf(b).localeCompare(nameOf(a), "zh-CN"));
      else if (state.sort === "category")
        list.sort(
          (a, b) =>
            String(a.categoryZh || "").localeCompare(String(b.categoryZh || ""), "zh-CN") ||
            countOf(b) - countOf(a)
        );
      return list;
    }

    function pluginCard(plugin) {
      const installed = installedPlugins.has(plugin.name);
      const isEnabled = enabledPlugins.has(plugin.name);
      const count = favCount(plugin, "plugin", plugin.name);
      const isFav = favorites.has(favKey("plugin", plugin.name));
      const initial = (plugin.displayName || plugin.name).trim().charAt(0).toUpperCase();
      return `
        <article class="card" data-id="${esc(plugin.name)}" data-kind="plugin">
          <div class="card-head">
            <div class="app-icon" style="background:${safeColor(plugin.brandColor)}">${esc(initial)}</div>
            <div class="title-wrap">
              <div class="title" title="${esc(plugin.displayName)}">${esc(plugin.displayName)}</div>
              <div class="sub">${esc(plugin.developerName || "Codex 社区")}${plugin.version ? " · v" + esc(plugin.version) : ""}</div>
            </div>
            <span class="badge">${esc(plugin.categoryZh || plugin.category || "其他")}</span>
          </div>
          <div class="desc">${esc(plugin.shortDescription)}</div>
          <div class="card-foot">
            <button class="fav-btn ${isFav ? "on" : ""}" type="button" data-act="fav" data-kind="plugin" data-id="${esc(plugin.name)}" title="收藏">
              ${STAR_SVG}<span>${fmtNum(count)}</span>
            </button>
            <span class="meta">${plugin.skillsCount || 0} 个 Skill</span>
            ${installed && plugin.authStatus === "connected" ? `<span class="installed">已连接</span>` : ""}
            <div class="actions">
              ${
                installed
                  ? `<button class="btn btn-ghost btn-sm" type="button" data-act="uninstall-plugin" data-plugin="${esc(plugin.name)}">卸载</button>
                     <button class="switch ${isEnabled ? "on" : ""}" type="button" role="switch" aria-checked="${isEnabled}" aria-label="${isEnabled ? "关闭插件" : "启用插件"}" data-act="toggle-plugin" data-plugin="${esc(plugin.name)}" title="${isEnabled ? "已启用，点击关闭" : "已关闭，点击启用"}"><span class="switch-knob"></span></button>`
                  : `<button class="btn btn-primary" type="button" data-act="install-plugin" data-plugin="${esc(plugin.name)}">安装</button>`
              }
            </div>
          </div>
        </article>`;
    }

    function skillCard(skill) {
      const standalone = installedSkills.has(skill.id);
      const pluginInstalled = installedPlugins.has(skill.pluginName);
      const count = favCount(skill, "skill", skill.id);
      const isFav = favorites.has(favKey("skill", skill.id));
      const owner = data.plugins.find((p) => p.name === skill.pluginName);
      const color = safeColor(owner ? owner.brandColor : "#4f46e5");
      const initial = (skill.name || "S").trim().charAt(0).toUpperCase();
      let action = "";
      if (standalone) {
        action = `<span class="installed">已下载</span><button class="btn btn-danger btn-sm" type="button" data-act="uninstall-skill" data-id="${esc(skill.id)}">移除</button>`;
      } else if (pluginInstalled) {
        const pluginEnabled = enabledPlugins.has(skill.pluginName);
        action = pluginEnabled
          ? `<span class="installed">所属插件已安装</span>`
          : `<span class="installed off">所属插件已关闭</span>`;
      } else {
        action = `<button class="btn btn-primary btn-sm" type="button" data-act="install-skill" data-id="${esc(skill.id)}">下载 Skill</button><button class="btn btn-ghost btn-sm" type="button" data-act="install-plugin" data-plugin="${esc(skill.pluginName)}">安装插件</button>`;
      }
      return `
        <article class="card" data-id="${esc(skill.id)}" data-kind="skill">
          <div class="card-head">
            <div class="app-icon skill" style="background:${color}">${esc(initial)}</div>
            <div class="title-wrap">
              <div class="title" title="${esc(skill.name)}">${esc(skill.name)}</div>
              <div class="sub">来自 ${esc(skill.pluginDisplayName)} · ${esc(skill.categoryZh || skill.category || "其他")}</div>
            </div>
          </div>
          <div class="desc">${esc(skill.desc)}</div>
          <div class="card-foot">
            <button class="fav-btn ${isFav ? "on" : ""}" type="button" data-act="fav" data-kind="skill" data-id="${esc(skill.id)}" title="收藏">
              ${STAR_SVG}<span>${fmtNum(count)}</span>
            </button>
            <div class="actions">${action}</div>
          </div>
        </article>`;
    }

    function updateHeader() {
      countPluginsEl.textContent = String(data.plugins.length);
      countSkillsEl.textContent = String(data.skills.length);
      const isPlugin = state.tab === "plugins";
      shadow.querySelectorAll('[data-act="tab"]').forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === state.tab);
      });
      heroTitleEl.textContent = isPlugin ? "发现适合你的 Codex 插件" : "浏览全部 Skill 技能";
      heroSubEl.textContent = isPlugin
        ? "中文名称与简介 · 一键安装到 Codex"
        : "按所属插件、类别和安装状态筛选 · 可直接下载单个 Skill 到 Codex";
      searchEl.placeholder = isPlugin ? "搜索插件名称、简介或分类" : "搜索 Skill 名称、简介或所属插件";
      const installedCount = isPlugin
        ? installedPlugins.size
        : data.skills.filter((s) => skillAvailable(s)).length;
      const total = isPlugin ? data.plugins.length : data.skills.length;
      const enabledCount = isPlugin
        ? Array.from(installedPlugins).filter((name) => enabledPlugins.has(name)).length
        : 0;
      statsEl.innerHTML =
        `<span class="stat">共 <b>${total}</b> 个${isPlugin ? "插件" : " Skill"}</span><span class="stat">已安装 <b>${installedCount}</b></span>` +
        (isPlugin ? `<span class="stat">已启用 <b>${enabledCount}</b></span>` : "");
    }

    function renderGrid() {
      const scrollTop = bodyEl.scrollTop;
      const list = getFiltered();
      const visible = list.slice(0, state.page * state.PAGE);
      gridEl.className = state.tab === "skills" ? "grid skills" : "grid";
      if (!visible.length) {
        gridEl.innerHTML = `<div class="empty">没有找到匹配的${state.tab === "plugins" ? "插件" : " Skill"}，试试调整搜索或筛选条件。</div>`;
      } else {
        gridEl.innerHTML = visible.map((item) => (state.tab === "plugins" ? pluginCard(item) : skillCard(item))).join("");
      }
      resultCountEl.textContent = `显示 ${visible.length} / 共 ${list.length} 个${state.tab === "plugins" ? "插件" : " Skill"}`;
      if (list.length > visible.length) {
        moreEl.style.display = "";
        moreEl.textContent = `加载更多（剩余 ${list.length - visible.length} 个）`;
      } else {
        moreEl.style.display = "none";
      }
      updateHeader();
      bodyEl.scrollTop = scrollTop;
    }

    async function refreshFromHost(showMessage) {
      try {
        const fresh = await rpc("refreshData");
        data = fresh;
        installedPlugins = new Set(fresh.installedPlugins || []);
        enabledPlugins = new Set(
          Array.isArray(fresh.enabledPlugins) ? fresh.enabledPlugins : fresh.installedPlugins || []
        );
        installedSkills = new Set(fresh.installedSkills || []);
        fillCategories();
        renderGrid();
        if (showMessage) toast("已刷新市场和安装状态");
      } catch (error) {
        if (showMessage) toast("刷新失败：" + (error.message || "扩展宿主未连接"), true);
      }
    }

    async function installPlugin(name, btn) {
      if (!name || btn.dataset.busy) return;
      btn.dataset.busy = "1";
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = "安装中…";
      try {
        await rpc("installPlugin", { name });
        installedPlugins.add(name);
        enabledPlugins.add(name);
        const plugin = data.plugins.find((p) => p.name === name);
        toast(`已安装「${plugin ? plugin.displayName : name}」`);
        renderGrid();
      } catch (error) {
        toast("安装失败：" + (error.message || "未知错误"), true);
        btn.disabled = false;
        btn.textContent = old;
        delete btn.dataset.busy;
      }
    }

    async function uninstallPlugin(name, btn) {
      if (!name || btn.dataset.busy) return;
      btn.dataset.busy = "1";
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = "卸载中…";
      try {
        await rpc("uninstallPlugin", { name });
        installedPlugins.delete(name);
        enabledPlugins.delete(name);
        const plugin = data.plugins.find((p) => p.name === name);
        toast(`已卸载「${plugin ? plugin.displayName : name}」`);
        renderGrid();
      } catch (error) {
        toast("卸载失败：" + (error.message || "未知错误"), true);
        btn.disabled = false;
        btn.textContent = old;
        delete btn.dataset.busy;
      }
    }

    async function togglePlugin(name, btn) {
      if (!name || btn.dataset.busy) return;
      const next = !enabledPlugins.has(name);
      btn.dataset.busy = "1";
      btn.disabled = true;
      try {
        await rpc("setPluginEnabled", { name, enabled: next });
        if (next) enabledPlugins.add(name);
        else enabledPlugins.delete(name);
        const plugin = data.plugins.find((p) => p.name === name);
        toast(`${next ? "已启用" : "已关闭"}「${plugin ? plugin.displayName : name}」`);
        renderGrid();
      } catch (error) {
        toast(`${next ? "启用" : "关闭"}失败：` + (error.message || "未知错误"), true);
        btn.disabled = false;
        delete btn.dataset.busy;
      }
    }

    async function installSkill(id, btn) {
      if (!id || btn.dataset.busy) return;
      btn.dataset.busy = "1";
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = "下载中…";
      try {
        await rpc("installSkill", { id });
        installedSkills.add(id);
        const skill = data.skills.find((s) => s.id === id);
        toast(`已下载 Skill「${skill ? skill.name : id}」，重启 Codex 后可在技能列表中使用`);
        renderGrid();
      } catch (error) {
        toast("下载失败：" + (error.message || "未知错误"), true);
        btn.disabled = false;
        btn.textContent = old;
        delete btn.dataset.busy;
      }
    }

    async function uninstallSkill(id, btn) {
      if (!id || btn.dataset.busy) return;
      btn.dataset.busy = "1";
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = "移除中…";
      try {
        await rpc("uninstallSkill", { id });
        installedSkills.delete(id);
        const skill = data.skills.find((s) => s.id === id);
        toast(`已移除 Skill「${skill ? skill.name : id}」`);
        renderGrid();
      } catch (error) {
        toast("移除失败：" + (error.message || "未知错误"), true);
        btn.disabled = false;
        btn.textContent = old;
        delete btn.dataset.busy;
      }
    }

    rootEl.addEventListener("click", (event) => {
      const target = event.target.closest("[data-act]");
      if (!target) return;
      const act = target.dataset.act;
      if (act === "refresh") refreshFromHost(true);
      else if (act === "disable") setEnabled(false, { persist: true });
      else if (act === "manage") openManagePage();
      else if (act === "tab") {
        if (state.tab === target.dataset.tab) return;
        state.tab = target.dataset.tab;
        state.page = 1;
        renderGrid();
      } else if (act === "more") {
        state.page += 1;
        renderGrid();
      } else if (act === "fav") {
        const key = favKey(target.dataset.kind, target.dataset.id);
        if (favorites.has(key)) favorites.delete(key);
        else favorites.add(key);
        saveFavorites();
        renderGrid();
      } else if (act === "install-plugin") {
        const name = target.dataset.plugin || (target.closest("[data-kind=plugin]") ? target.closest("[data-kind=plugin]").dataset.id : "");
        installPlugin(name, target);
      } else if (act === "uninstall-plugin") {
        const name = target.dataset.plugin || (target.closest("[data-kind=plugin]") ? target.closest("[data-kind=plugin]").dataset.id : "");
        uninstallPlugin(name, target);
      } else if (act === "toggle-plugin") {
        togglePlugin(target.dataset.plugin, target);
      } else if (act === "install-skill") {
        installSkill(target.dataset.id, target);
      } else if (act === "uninstall-skill") {
        uninstallSkill(target.dataset.id, target);
      }
    });
    searchEl.addEventListener("input", () => {
      state.query = searchEl.value || "";
      state.page = 1;
      renderGrid();
    });
    categoryEl.addEventListener("change", () => {
      state.category = categoryEl.value || "";
      state.page = 1;
      renderGrid();
    });
    statusEl.addEventListener("change", () => {
      state.status = statusEl.value || "";
      state.page = 1;
      renderGrid();
    });
    sortEl.addEventListener("change", () => {
      state.sort = sortEl.value || "fav_desc";
      state.page = 1;
      renderGrid();
    });

    const api = {
      __mounted: true,
      __version: String(CONFIG.version),
      resolve: resolveRpc,
      refresh: () => refreshFromHost(true),
      setEnabled: (next) => setEnabled(next, { persist: false }),
      unmount: function unmount() {
        try {
          removeManageRow();
        } catch {
          // ignore
        }
        try {
          if (resizeObserver) resizeObserver.disconnect();
        } catch {
          // ignore
        }
        try {
          if (observer) observer.disconnect();
        } catch {
          // ignore
        }
        clearInterval(syncTimer);
        window.removeEventListener("resize", onResize);
        try {
          hostEl.remove();
        } catch {
          // ignore
        }
        try {
          delete window.__CODEX_MARKET__;
        } catch {
          window.__CODEX_MARKET__ = undefined;
        }
      },
    };
    window.__CODEX_MARKET__ = api;

    let scheduled = false;
    function scheduleSync() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        syncPage();
      });
    }
    function onResize() {
      syncPage();
    }
    const observer = new MutationObserver(scheduleSync);
    try {
      observer.observe(document.body, { childList: true, subtree: true });
    } catch {
      // ignore
    }
    window.addEventListener("resize", onResize);
    const syncTimer = setInterval(syncPage, 700);

    fillCategories();
    updateHeader();
    renderGrid();
    syncPage();
  }

  if (document.body) boot();
  else document.addEventListener("DOMContentLoaded", boot, { once: true });
})();
