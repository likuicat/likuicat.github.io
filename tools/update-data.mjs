#!/usr/bin/env node
// ============================================================================
//  刷新独立主页的数据：
//    picture/manifest.json    扫描 picture/ 下的图片（供页面按 config.json 自动选图）
//    data/stats.json          GitHub 数据条（Stars / Commits / 近一年贡献 / 当前连续天数）
//    data/contributions.json  近一年贡献日历（371 天，供第二屏「贡献贪吃蛇」使用）
//  用法：node tools/update-data.mjs   （GitHub Actions 每天自动跑一次）
//  可选环境变量：GITHUB_TOKEN（提高 API 限额与获取贡献数据）
// ============================================================================

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const PICTURE_DIR = join(ROOT, "picture");
const MANIFEST_FILE = join(PICTURE_DIR, "manifest.json");
const STATS_FILE = join(ROOT, "data", "stats.json");
const CONTRIB_FILE = join(ROOT, "data", "contributions.json");

const USERNAME = "likuicat";
const TOKEN = process.env.GITHUB_TOKEN || "";
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const GRID_WEEKS = 53;
const GRID_DAYS = GRID_WEEKS * 7;

const ghHeaders = {
  Accept: "application/vnd.github+json",
  "User-Agent": `${USERNAME}-pages-updater`,
  "X-GitHub-Api-Version": "2022-11-28",
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

async function getJson(url, headers = ghHeaders) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
}

const shanghaiDate = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

// 日期统一按 UTC 计算，避免本机时区带来的偏移
const shiftDate = (dateStr, delta) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};

/* ---------------------------- 1. 图片清单 ---------------------------- */

function updateManifest() {
  const images = existsSync(PICTURE_DIR)
    ? readdirSync(PICTURE_DIR)
        .filter((f) => IMAGE_EXTS.has(extname(f).toLowerCase()))
        .sort((a, b) => a.localeCompare(b, "zh-CN"))
    : [];
  writeFileSync(MANIFEST_FILE, JSON.stringify({ images }, null, 2) + "\n", "utf8");
  console.log(`[manifest] ${images.length} 张图片：${images.join("、") || "（无）"}`);
  return images;
}

/* ---------------------------- 2. GitHub 数据 ---------------------------- */

async function fetchStars() {
  try {
    const repos = await getJson(`https://api.github.com/users/${USERNAME}/repos?per_page=100&type=owner`);
    return repos.filter((r) => !r.fork).reduce((sum, r) => sum + (r.stargazers_count || 0), 0);
  } catch (err) {
    console.warn(`[warn] 获取 Stars 失败：${err.message}`);
    return null;
  }
}

async function fetchCommits() {
  try {
    const data = await getJson(`https://api.github.com/search/commits?q=author:${USERNAME}&per_page=1`);
    return typeof data.total_count === "number" ? data.total_count : null;
  } catch (err) {
    console.warn(`[warn] 获取 Commits 失败：${err.message}`);
    return null;
  }
}

async function fetchContributions() {
  try {
    const res = await fetch(`https://github.com/users/${USERNAME}/contributions`, {
      headers: { "User-Agent": `Mozilla/5.0 ${USERNAME}-pages-updater` },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();

    const countsById = new Map();
    for (const m of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
      const text = m[2].trim();
      const n = /^No contributions/i.test(text) ? 0 : parseInt(text.replace(/,/g, ""), 10);
      countsById.set(m[1], Number.isFinite(n) ? n : 0);
    }

    const days = [];
    for (const m of html.matchAll(/<td\b[^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"[^>]*>/g)) {
      const tag = m[0];
      const id = tag.match(/\bid="([^"]+)"/)?.[1];
      const rawLevel = parseInt(tag.match(/\bdata-level="(\d)"/)?.[1] ?? "0", 10);
      const level = Number.isFinite(rawLevel) ? Math.max(0, Math.min(4, rawLevel)) : 0;
      let count = id && countsById.has(id) ? countsById.get(id) : null;
      if (count === null) count = level > 0 ? 1 : 0;
      days.push({ date: m[1], count, level });
    }
    if (!days.length) throw new Error("未解析到贡献日历数据");
    days.sort((a, b) => a.date.localeCompare(b.date));

    const today = shanghaiDate();
    const map = new Map(days.map((d) => [d.date, d.count]));
    const total = days.filter((d) => d.date <= today).reduce((s, d) => s + d.count, 0);

    let cursor = today;
    if ((map.get(cursor) ?? 0) === 0) cursor = shiftDate(today, -1);
    let streak = 0;
    while ((map.get(cursor) ?? 0) > 0) {
      streak += 1;
      cursor = shiftDate(cursor, -1);
    }
    return { total, streak, days };
  } catch (err) {
    console.warn(`[warn] 获取贡献数据失败：${err.message}`);
    return { total: null, streak: null, days: null };
  }
}

/* ---------------------- 3. 贡献日历（371 天网格） ---------------------- */

function buildContributionsGrid(calendarDays, today) {
  const byDate = new Map(calendarDays.map((d) => [d.date, d]));
  // 以今天所在周的周日为最后一列起点，往前 52 周，共 53 列 × 7 行
  const anchor = new Date(`${today}T00:00:00Z`);
  anchor.setUTCDate(anchor.getUTCDate() - anchor.getUTCDay() - (GRID_WEEKS - 1) * 7);
  const start = anchor.toISOString().slice(0, 10);

  const out = [];
  for (let i = 0; i < GRID_DAYS; i++) {
    const date = shiftDate(start, i);
    const hit = date <= today ? byDate.get(date) : null;
    out.push({
      date,
      count: hit ? hit.count : 0,
      level: hit ? hit.level : 0,
    });
  }
  return out;
}

async function main() {
  updateManifest();

  const today = shanghaiDate();
  const [stars, commits, contrib] = await Promise.all([fetchStars(), fetchCommits(), fetchContributions()]);

  // 抓取失败的字段保留上一次的值，避免一次网络抖动把数据清空
  let prev = {};
  if (existsSync(STATS_FILE)) {
    try { prev = JSON.parse(readFileSync(STATS_FILE, "utf8")); } catch {}
  }
  const keep = (fresh, old) => (fresh === null || fresh === undefined ? (old ?? null) : fresh);

  const stats = {
    stars: keep(stars, prev.stars),
    commits: keep(commits, prev.commits),
    contributions: keep(contrib.total, prev.contributions),
    streak: keep(contrib.streak, prev.streak),
    updatedAt: today,
  };
  writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2) + "\n", "utf8");
  console.log(`[stats] ${JSON.stringify(stats)}`);

  // 贡献日历：抓取失败时不覆盖旧文件；旧文件不存在才写 371 天全 0 占位
  if (contrib.days) {
    const days = buildContributionsGrid(contrib.days, today);
    writeFileSync(CONTRIB_FILE, JSON.stringify({ updatedAt: today, days }, null, 2) + "\n", "utf8");
    const active = days.filter((d) => d.level > 0 || d.count > 0).length;
    console.log(`[contributions] ${days.length} 天（${days[0].date} ~ ${days[days.length - 1].date}），有贡献 ${active} 天`);
  } else if (existsSync(CONTRIB_FILE)) {
    console.warn("[warn] 贡献日历抓取失败，保留旧的 data/contributions.json");
  } else {
    const days = buildContributionsGrid([], today);
    writeFileSync(CONTRIB_FILE, JSON.stringify({ updatedAt: today, stale: true, days }, null, 2) + "\n", "utf8");
    console.warn("[warn] 贡献日历抓取失败，已写入 371 天全 0 占位（stale）");
  }
}

main().catch((err) => {
  console.error(`[error] ${err.message}`);
  process.exit(1);
});
