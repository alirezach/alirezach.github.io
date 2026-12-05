// Copies the site's web fonts from Google Fonts into fonts/ and writes
// styles/fonts.scss, so the pages load their fonts from this site and make
// no request to a font service. Run it from the project folder, once, or
// again to pick up a newer version of the fonts:
//
//   quarto run scripts/fetch-fonts.ts
//
// Vazirmatn sets Persian and English text; Roboto Mono sets dates and figures.
// Both are published under the SIL Open Font License, and the licence texts
// are saved next to the font files. Nothing is written unless every download
// succeeds, so a failed run leaves the fonts as they were.

import { mkdirSync, writeFileSync } from "node:fs";
import process from "node:process";

// Google splits each font by script: `parts` are the ones the site needs.
const FONTS = [
  {
    family: "Vazirmatn",
    query: "Vazirmatn:wght@100..900",
    parts: ["arabic", "latin", "latin-ext"],
    licence: "https://raw.githubusercontent.com/google/fonts/main/ofl/vazirmatn/OFL.txt",
  },
  {
    family: "Roboto Mono",
    query: "Roboto+Mono:wght@100..700",
    parts: ["latin", "latin-ext"],
    licence: "https://raw.githubusercontent.com/google/fonts/main/ofl/robotomono/OFL.txt",
  },
];
const CSS_URL = "https://fonts.googleapis.com/css2?" +
  FONTS.map((font) => "family=" + font.query).join("&") + "&display=swap";
// Google sends WOFF2 files only to a browser it knows.
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) " +
  "Chrome/131.0.0.0 Safari/537.36";
const ATTEMPTS = 3;
const TIMEOUT_MS = 20000;

const slug = (family: string) => family.toLowerCase().replace(/\s+/g, "-");
const field = (block: string, name: string) =>
  (block.match(new RegExp(name + ":\\s*([^;]+);")) || ["", ""])[1].trim();

async function get(url: string): Promise<Response> {
  let problem: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": BROWSER },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return res;
      problem = new Error(`HTTP ${res.status} for ${url}`);
    } catch (err) {
      problem = err;
    }
    if (attempt < ATTEMPTS) await new Promise((done) => setTimeout(done, 1500 * attempt));
  }
  throw problem;
}

async function main() {
  const files: Record<string, Uint8Array | string> = {};
  const rules: string[] = [];
  const found: Record<string, string[]> = {};

  const css = await (await get(CSS_URL)).text();
  for (const [, part, block] of css.matchAll(/\/\*\s*([a-z-]+)\s*\*\/\s*@font-face\s*\{([^}]+)\}/g)) {
    const family = field(block, "font-family").replace(/['"]/g, "");
    const font = FONTS.find((item) => item.family === family);
    if (!font || !font.parts.includes(part)) continue;
    const style = field(block, "font-style") || "normal";
    const weight = field(block, "font-weight");
    const range = field(block, "unicode-range");
    const url = (block.match(/url\((https:[^)]+\.woff2)\)/) || [])[1];
    if (!url || !weight || !range) throw new Error(`${family}, ${part}: the answer has an unexpected form`);

    const name = slug(family) + "-" + part + (style === "normal" ? "" : "-" + style) + ".woff2";
    const bytes = new Uint8Array(await (await get(url)).arrayBuffer());
    if (new TextDecoder().decode(bytes.slice(0, 4)) !== "wOF2") {
      throw new Error(`${url} is not a WOFF2 file`);
    }
    files[`fonts/${name}`] = bytes;
    (found[family] ||= []).push(part);
    rules.push([
      "@font-face {",
      `  font-family: "${family}";`,
      `  font-style: ${style};`,
      `  font-weight: ${weight};`,
      "  font-display: swap;",
      `  src: url("fonts/${name}") format("woff2");`,
      `  unicode-range: ${range};`,
      "}",
    ].join("\n"));
  }

  for (const font of FONTS) {
    const missing = font.parts.filter((part) => !(found[font.family] || []).includes(part));
    if (missing.length) throw new Error(`${font.family}: no ${missing.join(", ")} part in the answer`);
    const licence = await (await get(font.licence)).text();
    if (!/SIL OPEN FONT LICENSE/i.test(licence)) throw new Error(`${font.licence} is not the licence text`);
    files[`fonts/OFL-${slug(font.family)}.txt`] = licence;
  }

  files["styles/fonts.scss"] = [
    "/*-- scss:rules --*/",
    "",
    "/* Web fonts served from this site. scripts/fetch-fonts.ts writes this file",
    "   and the font files in fonts/. The paths start from the project folder:",
    "   Quarto copies each font file next to the stylesheet it compiles. */",
    "",
    "/*! " + FONTS.map((font) => font.family).join(" and ") + ": SIL Open Font License 1.1.",
    "    The licence texts are in the folder fonts/ at the top of this site. */",
    "",
    rules.join("\n\n"),
    "",
  ].join("\n");

  mkdirSync("fonts", { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    writeFileSync(path, content);
    console.log(`${path}: ${content.length} ${typeof content === "string" ? "characters" : "bytes"}`);
  }
  console.log(`fonts: ${rules.length} font faces written`);
}

try {
  await main();
} catch (err) {
  console.error("fonts: nothing written. " + (err instanceof Error ? err.message : String(err)));
  process.exit(1);
}
