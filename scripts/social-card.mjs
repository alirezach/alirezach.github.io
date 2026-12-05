// Writes the picture that link previews show (Telegram, X, Facebook): the top
// of the home page as it renders, 1200 × 630 pixels, in the light colour
// scheme. Usage: node scripts/social-card.mjs <docs folder> <picture file>
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const [docsArg = "docs", outArg = "docs/images/social-card.png"] = process.argv.slice(2);
const docs = path.resolve(docsArg);
const out = path.resolve(outArg);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "text/xml",
  ".txt": "text/plain",
};

// The landscape and the portrait are drawn by the page's own script, and a
// browser lets a script read a picture only when it comes from the same
// address as the page. So the site is served from a local address, not opened
// as a file.
const server = http.createServer((req, res) => {
  let file = path.join(docs, decodeURIComponent(new URL(req.url, "http://localhost").pathname));
  if (file.endsWith(path.sep)) file = path.join(file, "index.html");
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
    colorScheme: "light",
  });
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1000); // the landscape and the portrait are drawn after load
  // Slightly smaller, so that the name and the role both fit in the picture.
  await page.addStyleTag({ content: "html { zoom: 0.88; }" });
  await page.waitForTimeout(500);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  console.log(`wrote ${out}`);
} finally {
  await browser.close();
  server.close();
}
