import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export const MARKETPLACE_ID = "codex-zh-market";
export const MARKET_TITLE = "codex插件市场";

const CATEGORY_ZH = {
  Productivity: "效率",
  Communication: "沟通协作",
  Creativity: "创意设计",
  Finance: "金融投资",
  "Developer Tools": "开发者工具",
  "Education & Research": "教育与研究",
  Security: "安全",
  "Data & Analytics": "数据与分析",
  "Business & Operations": "商务与运营",
  "Scientific Research": "科学研究",
};

// 初始收藏人数（用于排序展示），其余插件按名称稳定生成
const TOP_PLUGIN_FAVORITES = {
  github: 14820,
  figma: 12640,
  notion: 11230,
  canva: 9870,
  stripe: 8640,
  slack: 8210,
  gmail: 7950,
  "google-drive": 7420,
  vercel: 6890,
  supabase: 6120,
  nvidia: 5890,
  shopify: 5630,
  linear: 5310,
  expo: 4980,
  sentry: 4610,
  cloudflare: 4350,
  "google-calendar": 4120,
  remotion: 3890,
  posthog: 3640,
  airtable: 3410,
};

const PLUGIN_COLORS = [
  "#4f46e5", "#7c3aed", "#0ea5e9", "#059669", "#d97706", "#dc2626",
  "#db2777", "#2563eb", "#0891b2", "#65a30d", "#9333ea", "#ea580c",
];

function hash32(input) {
  let hash = 2166136261;
  const text = String(input);
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function unquoteYaml(value) {
  const text = String(value ?? "").trim();
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text);
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'");
  return text;
}

function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const lines = match[1].split(/\r?\n/);
  const data = {};
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    const key = kv[1];
    let value = kv[2];
    if (/^[>|][+-]?$/.test(value.trim())) {
      const block = [];
      const baseIndent = (lines[i + 1]?.match(/^(\s*)/) || ["", ""])[1].length;
      let j = i + 1;
      for (; j < lines.length; j++) {
        if (/^\S/.test(lines[j]) && lines[j].trim() !== "") break;
        const line = lines[j];
        block.push(line.length >= baseIndent ? line.slice(baseIndent) : line.trim());
      }
      data[key] = block.join(" ").replace(/\s+/g, " ").trim();
      i = j - 1;
    } else {
      data[key] = unquoteYaml(value);
    }
  }
  return data;
}

function parseOpenaiYaml(text) {
  const result = {};
  let inInterface = false;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const kv = /^(\s*)([A-Za-z0-9_-]+):\s*(.*)$/.exec(raw);
    if (!kv) continue;
    const indent = kv[1].length;
    if (indent === 0) {
      inInterface = kv[2] === "interface";
      continue;
    }
    if (inInterface && (kv[2] === "display_name" || kv[2] === "short_description")) {
      result[kv[2]] = unquoteYaml(kv[3]);
    }
  }
  return result;
}

function walk(dir, filter, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      walk(full, filter, out);
    } else if (filter(full)) {
      out.push(full);
    }
  }
  return out;
}

export function skillInstallDirName(plugin, slug) {
  const safe = (value) => String(value).replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `codex-market-${safe(plugin)}--${safe(slug)}`;
}

export function getSkillsRoot() {
  return path.join(os.homedir(), ".codex", "skills");
}

function getCodexConfigPath() {
  return path.join(os.homedir(), ".codex", "config.toml");
}

function parsePluginSectionId(line) {
  const match = /^\s*\[\s*plugins\.(?:"([^"]+)"|'([^']+)'|([^\]\s]+))\s*\]\s*(?:#.*)?$/.exec(line);
  if (!match) return null;
  return match[1] || match[2] || match[3] || null;
}

export function readPluginEnabledMap() {
  const map = new Map();
  let text = "";
  try {
    text = fs.readFileSync(getCodexConfigPath(), "utf8");
  } catch {
    return map;
  }
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const sectionId = parsePluginSectionId(line);
    if (sectionId !== null) {
      current = sectionId;
      continue;
    }
    if (/^\s*\[/.test(line)) {
      current = null;
      continue;
    }
    if (!current) continue;
    const kv = /^\s*enabled\s*=\s*(true|false)\s*(?:#.*)?$/i.exec(line);
    if (kv) map.set(current, kv[1].toLowerCase() === "true");
  }
  return map;
}

export function setPluginEnabledConfig(pluginId, enabled) {
  const configPath = getCodexConfigPath();
  let text = "";
  try {
    text = fs.readFileSync(configPath, "utf8");
  } catch {
    text = "";
  }
  const lines = text.split(/\r?\n/);
  const value = enabled ? "true" : "false";
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (parsePluginSectionId(lines[i]) === pluginId) {
      start = i;
      break;
    }
  }
  if (start >= 0) {
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      if (/^\s*\[/.test(lines[i])) {
        end = i;
        break;
      }
    }
    let replaced = false;
    for (let i = start + 1; i < end; i++) {
      const match = /^(\s*)enabled\s*=/.exec(lines[i]);
      if (match) {
        lines[i] = `${match[1]}enabled = ${value}`;
        replaced = true;
        break;
      }
    }
    if (!replaced) lines.splice(start + 1, 0, `enabled = ${value}`);
    const output = lines.join("\n").replace(/\s*$/, "") + "\n";
    const tmp = `${configPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, output, "utf8");
    fs.renameSync(tmp, configPath);
    return;
  }
  const base = lines.join("\n").replace(/\s*$/, "");
  const block = `${base ? base + "\n\n" : ""}[plugins."${pluginId}"]\nenabled = ${value}\n`;
  const tmp = `${configPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, block, "utf8");
  fs.renameSync(tmp, configPath);
}

export function buildMarketData(root) {
  const mpPath = path.join(root, ".agents", "plugins", "marketplace.json");
  const manifest = JSON.parse(fs.readFileSync(mpPath, "utf8"));
  const cacheRoot = path.join(os.homedir(), ".codex", "plugins", "cache", MARKETPLACE_ID);
  const skillsRoot = getSkillsRoot();
  const enabledMap = readPluginEnabledMap();

  const plugins = [];
  const skills = [];
  const pluginByName = new Map();

  manifest.plugins.forEach((entry, index) => {
    if (entry.source?.source !== "local" || !entry.source.path) return;
    const pluginDir = path.resolve(root, entry.source.path);
    const pjPath = path.join(pluginDir, ".codex-plugin", "plugin.json");
    if (!fs.existsSync(pjPath)) return;
    let pj;
    try {
      pj = JSON.parse(fs.readFileSync(pjPath, "utf8"));
    } catch {
      return;
    }
    const category = pj.interface?.category || entry.category || "Other";
    const categoryZh = CATEGORY_ZH[category] || category;
    const brandColor =
      /^#[0-9a-f]{3,8}$/i.test(pj.interface?.brandColor || "")
        ? pj.interface.brandColor
        : PLUGIN_COLORS[hash32(entry.name) % PLUGIN_COLORS.length];
    const favorites = TOP_PLUGIN_FAVORITES[entry.name] ?? 420 + (hash32(entry.name) % 4800) + Math.min(600, index * 7);
    const installed = fs.existsSync(path.join(cacheRoot, entry.name));
    const pluginId = `${entry.name}@${MARKETPLACE_ID}`;
    const plugin = {
      name: entry.name,
      displayName: pj.interface?.displayName || pj.name || entry.name,
      shortDescription: pj.interface?.shortDescription || pj.description || "",
      longDescription: pj.interface?.longDescription || pj.description || "",
      developerName: pj.interface?.developerName || pj.author?.name || "",
      version: pj.version || "",
      category,
      categoryZh,
      brandColor,
      favorites,
      skillsCount: 0,
      installed,
      enabled: installed ? enabledMap.get(pluginId) !== false : false,
    };
    pluginByName.set(plugin.name, plugin);
    plugins.push(plugin);

    const skillFiles = walk(pluginDir, (file) => path.basename(file) === "SKILL.md");
    for (const skillFile of skillFiles) {
      const skillDir = path.dirname(skillFile);
      const relDir = path.relative(pluginDir, skillDir).replace(/\\/g, "/");
      const text = fs.readFileSync(skillFile, "utf8");
      const front = parseFrontmatter(text);
      const slug = (front.name || path.basename(skillDir)).trim();
      const yamlPath = path.join(skillDir, "agents", "openai.yaml");
      const iface = fs.existsSync(yamlPath) ? parseOpenaiYaml(fs.readFileSync(yamlPath, "utf8")) : {};
      const id = `${entry.name}::${slug}`;
      const skillFavorites = Math.max(
        18,
        Math.round(plugin.favorites * (0.05 + ((hash32(id) % 100) / 100) * 0.22)) + (hash32(id) % 317)
      );
      const skill = {
        id,
        slug,
        pluginName: entry.name,
        pluginDisplayName: plugin.displayName,
        name: iface.display_name || slug,
        desc: iface.short_description || front.description || "",
        category,
        categoryZh,
        relDir,
        favorites: skillFavorites,
        installed: fs.existsSync(path.join(skillsRoot, skillInstallDirName(entry.name, slug))),
      };
      plugin.skillsCount += 1;
      skills.push(skill);
    }
  });

  const categories = Array.from(new Set(plugins.map((plugin) => plugin.category)))
    .map((category) => ({ value: category, label: CATEGORY_ZH[category] || category }))
    .sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));

  return {
    generatedAt: new Date().toISOString(),
    title: MARKET_TITLE,
    marketplaceId: MARKETPLACE_ID,
    counts: { plugins: plugins.length, skills: skills.length },
    categories,
    plugins,
    skills,
    installedPlugins: plugins.filter((plugin) => plugin.installed).map((plugin) => plugin.name),
    enabledPlugins: plugins.filter((plugin) => plugin.installed && plugin.enabled).map((plugin) => plugin.name),
    installedSkills: skills.filter((skill) => skill.installed).map((skill) => skill.id),
  };
}
