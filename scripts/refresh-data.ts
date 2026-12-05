// Pre-render step (see `pre-render` in _quarto.yml).
//
// Refreshes data/live.json with the numbers on the site that change over time:
//   - the USD to rial series from alirezach/usd2Rials-tracker (monthly averages)
//   - the public repositories: star and fork counts, and the list behind
//     "Only on GitHub" on the Projects page
//   - how many sources each list in awesome-iran-opendata holds
//   - the posts on the Persian blog, from its feed
//
// It must never break a render. Every source is fetched on its own with a
// timeout; when one fails, the values already in data/live.json are kept.
// The file is only refreshed when it is older than MAX_AGE_HOURS, so repeated
// local renders stay fast and work offline. Set REFRESH_DATA=1 to force it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const ROOT = process.env.QUARTO_PROJECT_DIR || ".";
const OUT = `${ROOT}/data/live.json`;
const MAX_AGE_HOURS = 12;
const TIMEOUT_MS = 12000;

const USER = "alirezach";
const USD_CSV =
  `https://raw.githubusercontent.com/${USER}/usd2Rials-tracker/main/USD2Rials.csv`;
const REPOS_API = `https://api.github.com/users/${USER}/repos?per_page=100`;
const BLOG_FEED = `https://${USER}.github.io/persian/index.xml`;
const OPENDATA_LISTS = [
  "government",
  "international",
  "independent",
  "platforms",
  "research",
  "datasets",
];
const opendataCsv = (name: string) =>
  `https://raw.githubusercontent.com/${USER}/awesome-iran-opendata/main/data/${name}.csv`;

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const headers: Record<string, string> = { "User-Agent": `${USER}.github.io build` };
  // A build on GitHub passes a token (see the workflow). With it the API does
  // not turn the request away when many builds share one address.
  const token = process.env.GITHUB_TOKEN;
  if (token && url.startsWith("https://api.github.com/")) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(url, { signal: controller.signal, headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// Small CSV reader: handles quoted fields, doubled quotes and line breaks
// inside quotes. Returns rows of strings.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

// "9/29/1981" (month/day/year) or "1981-09-29" -> [year, month, day]
function parseGregorian(value: string): [number, number, number] | null {
  const s = value.trim();
  let y = 0, m = 0, d = 0;
  if (s.includes("/")) {
    const p = s.split("/").map(Number);
    if (p.length !== 3) return null;
    if (p[0] > 31) [y, m, d] = p;
    else [m, d, y] = p;
  } else if (s.includes("-")) {
    const p = s.split("-").map(Number);
    if (p.length !== 3) return null;
    [y, m, d] = p;
  } else {
    return null;
  }
  if (!(y >= 1970 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  return [y, m, d];
}

// "1405/09/11" -> [year, month, day] in the Persian calendar
function parseJalali(value: string): [number, number, number] | null {
  const p = value.trim().split("/").map(Number);
  if (p.length !== 3) return null;
  const [y, m, d] = p;
  if (!(y >= 1300 && y <= 1500 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  return [y, m, d];
}

// Persian calendar date -> Gregorian, with the 33-year leap cycle. It agrees
// with the official calendar for every day the archive covers.
function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  jy += 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) +
    jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    days -= 1;
    gy += 100 * Math.floor(days / 36524);
    days %= 36524;
    if (days >= 365) days += 1;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  let gd = days + 1;
  while (gm < 11 && gd > lengths[gm]) gd -= lengths[gm++];
  return [gy, gm + 1, gd];
}

const dayNumber = (d: [number, number, number]) => Date.UTC(d[0], d[1] - 1, d[2]) / 864e5;

const pad = (n: number) => String(n).padStart(2, "0");

function buildUsd(csv: string) {
  const rows = parseCsv(csv);
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const iGr = head.indexOf("date_gr");
  const iPr = head.indexOf("date_pr");
  const iVal = head.indexOf("price_avg");
  const iSrc = head.indexOf("source");
  if (iGr < 0 || iVal < 0) throw new Error("unexpected columns: " + head.join(","));

  type Day = { t: number; date: string; date_fa: string; value: number };
  const days: Day[] = [];
  const sources = new Set<string>();
  let shifted = 0;
  let firstShifted = "";
  for (const r of rows.slice(1)) {
    let g = parseGregorian(r[iGr] || "");
    const value = Number(String(r[iVal] || "").replace(/[, ]/g, ""));
    if (!g || !(value > 0)) continue;
    const dateFa = iPr >= 0 ? (r[iPr] || "").trim() : "";
    // The tracker copies the Persian date from its source and works out the
    // Gregorian one. Rows added since May 2026 carry a Gregorian date one day
    // early; those take the date their Persian date stands for.
    const j = parseJalali(dateFa);
    if (j) {
      const fromJalali = jalaliToGregorian(j[0], j[1], j[2]);
      if (dayNumber(fromJalali) - dayNumber(g) === 1) {
        g = fromJalali;
        shifted += 1;
        if (!firstShifted) firstShifted = dateFa;
      }
    }
    days.push({
      t: g[0] * 10000 + g[1] * 100 + g[2],
      date: `${g[0]}-${pad(g[1])}-${pad(g[2])}`,
      date_fa: dateFa,
      value,
    });
    if (iSrc >= 0 && r[iSrc]) sources.add(r[iSrc].trim());
  }
  if (days.length < 1000) throw new Error(`only ${days.length} usable rows`);
  if (shifted > 0) {
    console.log(
      `live data: ${shifted} USD rows dated from their Persian date, from ${firstShifted} on (Gregorian column one day early)`,
    );
  }
  days.sort((a, b) => a.t - b.t);

  // Monthly averages keyed by YYYYMM.
  const sums = new Map<number, [number, number]>();
  for (const d of days) {
    const key = Math.floor(d.t / 100);
    const cur: [number, number] = sums.get(key) || [0, 0];
    cur[0] += d.value;
    cur[1] += 1;
    sums.set(key, cur);
  }
  const monthly = [...sums.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([key, [sum, n]]) => [key, Math.round(sum / n)]);
  if (monthly.length < 100) throw new Error(`only ${monthly.length} months`);

  const strip = (d: Day) => ({ date: d.date, date_fa: d.date_fa, value: d.value });
  return {
    rows: days.length,
    first: strip(days[0]),
    latest: strip(days[days.length - 1]),
    previous: strip(days[days.length - 2]),
    sources: [...sources].sort(),
    monthly,
  };
}

// Public repositories that are the author's own (no forks): the counts shown
// next to the projects, and the list for "Only on GitHub", newest first.
function buildGithub(json: string) {
  const all = JSON.parse(json);
  if (!Array.isArray(all) || all.length === 0) throw new Error("no repositories returned");
  const counts: Record<string, { stars: number; forks: number }> = {};
  const repos: {
    name: string;
    description: string;
    language: string;
    pushed: string;
    homepage: string;
    stars: number;
  }[] = [];
  for (const r of all) {
    if (r.fork || r.private) continue;
    counts[r.name] = { stars: r.stargazers_count || 0, forks: r.forks_count || 0 };
    if (r.archived) continue;
    repos.push({
      name: String(r.name),
      description: String(r.description || "").trim(),
      language: String(r.language || ""),
      pushed: String(r.pushed_at || "").slice(0, 10),
      homepage: String(r.homepage || "").trim(),
      stars: r.stargazers_count || 0,
    });
  }
  repos.sort((a, b) => b.pushed.localeCompare(a.pushed) || a.name.localeCompare(b.name));
  return { counts, repos };
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function xmlText(value: string): string {
  return value
    .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1")
    .replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, name: string) => {
      if (name[0] === "#") {
        const code = name[1] === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return XML_ENTITIES[name] ?? whole;
    })
    .trim();
}

// Posts of the Persian blog from its RSS feed: title, address and day.
function buildBlog(xml: string) {
  const posts: { title: string; url: string; date: string }[] = [];
  for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const pick = (tag: string) => {
      const found = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(match[1]);
      return found ? xmlText(found[1]) : "";
    };
    const title = pick("title");
    const url = pick("link");
    const when = Date.parse(pick("pubDate"));
    if (!title || !/^https?:\/\//.test(url) || Number.isNaN(when)) continue;
    // A post is dated at midnight where it was written. Four and a half hours
    // bring that moment back to the same calendar day for Tehran in any year,
    // and leave a date written in UTC where it is.
    const day = new Date(when + 4.5 * 36e5);
    posts.push({
      title,
      url,
      date: `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`,
    });
  }
  if (posts.length === 0) throw new Error("no posts in the feed");
  posts.sort((a, b) => b.date.localeCompare(a.date));
  return posts;
}

function countActive(csv: string): number {
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new Error("empty list");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const iActive = head.indexOf("active");
  return rows.slice(1).filter((r) =>
    iActive < 0 || String(r[iActive] || "").trim().toLowerCase() !== "false"
  ).length;
}

async function main() {
  let live: Record<string, unknown> = {};
  if (existsSync(OUT)) {
    try {
      live = JSON.parse(readFileSync(OUT, "utf8"));
    } catch {
      live = {};
    }
  }

  const force = process.env.REFRESH_DATA === "1";
  const age = live.generated
    ? (Date.now() - Date.parse(String(live.generated))) / 36e5
    : Infinity;
  if (!force && age < MAX_AGE_HOURS) {
    console.log(`live data: ${age.toFixed(1)} h old, kept as is`);
    return;
  }

  let changed = false;
  const step = async (label: string, run: () => Promise<void>) => {
    try {
      await run();
      changed = true;
      console.log(`live data: ${label} refreshed`);
    } catch (err) {
      console.log(`live data: ${label} kept (${(err as Error).message})`);
    }
  };

  await step("USD series", async () => {
    live.usd = buildUsd(await fetchText(USD_CSV));
  });
  await step("GitHub repositories", async () => {
    const github = buildGithub(await fetchText(REPOS_API));
    live.github = github.counts;
    live.repos = github.repos;
  });
  await step("Persian blog posts", async () => {
    live.blog = buildBlog(await fetchText(BLOG_FEED));
  });
  await step("open data lists", async () => {
    const counts: Record<string, number> = {};
    for (const name of OPENDATA_LISTS) {
      counts[name] = countActive(await fetchText(opendataCsv(name)));
    }
    live.opendata = counts;
  });

  if (!changed) return;
  live.generated = new Date().toISOString();
  mkdirSync(`${ROOT}/data`, { recursive: true });
  writeFileSync(OUT, JSON.stringify(live) + "\n");
}

try {
  await main();
} catch (err) {
  console.log(`live data: skipped (${(err as Error).message})`);
}
