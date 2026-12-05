/* pixel.js: the pixel art on the home page.

   1. The landscape. Its hill is a chart: every column is a stretch of months,
      as high as the price of one US dollar in rials (log scale). The numbers
      are in the page, written by filters/pixel.lua from data/live.json.
      Moving the pointer across the hill, or the arrow keys, reads a month.
   2. The portrait, redrawn in a few shades of blue. The photo shows through
      when the pointer rests on it (styles/home.scss).

   Both are drawn small, one canvas pixel for one art pixel, and enlarged by
   the stylesheet with image-rendering: pixelated. */
(() => {
  "use strict";

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const number = new Intl.NumberFormat("en-US");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const colours = (set) => {
    const out = {};
    for (const name in set) out[name] = Array.isArray(set[name]) ? set[name].map(rgb) : rgb(set[name]);
    return out;
  };

  // Day in the light theme, night in the dark one.
  const DAY = colours({
    sky: ["#0081c0", "#41a1cf", "#84c5e4", "#c4e5f2"],
    disc: "#ffd75e",
    cloud: "#fefffc",
    cloudShade: "#cfe7f3",
    grass: "#8fd07a",
    hill: ["#4f9d5a", "#3b8251", "#2e6a49"],
    stem: "#2e6a49",
    petals: ["#ffd23f", "#ff9ec4", "#ff7a59"],
    hearts: ["#e2711d", "#ffd23f", "#ffd23f"],
    mark: "#fefffc",
    markHeart: "#ffd23f",
  });
  const NIGHT = colours({
    sky: ["#1f1f29", "#282834", "#2f3653", "#3d4b72"],
    disc: "#f3f0dc",
    cloud: "#3b4263",
    cloudShade: "#333a59",
    grass: "#3f8a72",
    hill: ["#2b6259", "#234f4d", "#1b3d41"],
    stem: "#3f8a72",
    petals: ["#f2c14e", "#f08fb4", "#f0805f"],
    hearts: ["#c9601a", "#f2c14e", "#f2c14e"],
    mark: "#fefffc",
    markHeart: "#f2c14e",
    star: "#fefffc",
    starDim: "#8c95b8",
  });

  // Clouds: rows of [first pixel, length], top row first.
  const CLOUDS = [
    [[3, 5], [1, 9], [0, 12], [1, 10]],
    [[2, 4], [0, 8], [1, 6]],
    [[4, 4], [1, 8], [0, 10]],
  ];
  // Flower heads on a 3 by 3 grid: 1 is a petal, 2 the heart.
  const HEADS = [
    [0, 1, 0, 1, 2, 1, 0, 1, 0],
    [1, 0, 1, 1, 2, 1, 0, 1, 0],
    [0, 0, 0, 0, 1, 0, 0, 1, 0],
  ];
  const PLUS = HEADS[0];

  // Ordered dither: flat bands of colour with a speckled edge between them.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const banded = (bands, t, x, y) => {
    const pos = Math.max(0, Math.min(0.9999, t)) * bands.length;
    const k = Math.floor(pos);
    const f = pos - k;
    if (k === bands.length - 1 || f < 0.6) return bands[k];
    return (f - 0.6) / 0.4 > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? bands[k + 1] : bands[k];
  };

  // The same "random" numbers on every visit.
  const hash = (n) => {
    let x = Math.imul(n + 0x9e3779b9, 0x85ebca6b);
    x ^= x >>> 13;
    x = Math.imul(x, 0xc2b2ae35);
    return (x ^ (x >>> 16)) >>> 0;
  };

  /* ---------------------------------------------------------------- */
  /* Landscape                                                         */
  /* ---------------------------------------------------------------- */

  function initScene(root) {
    const view = root.querySelector("[data-scene-view]");
    const canvas = root.querySelector("canvas");
    if (!view || !canvas || !canvas.getContext) return;
    const ctx = canvas.getContext("2d");
    const valueEl = root.querySelector("[data-scene-value]");
    const whenEl = root.querySelector("[data-scene-when]");

    // Monthly values, the first month as YYYYMM. 0 marks a month without a rate.
    let values = null;
    let firstMonth = 0;
    try {
      const data = JSON.parse(root.querySelector("[data-scene-json]").textContent);
      if (Array.isArray(data.values) && data.values.filter((v) => v > 0).length > 1) {
        values = data.values;
        firstMonth = Math.floor(data.first / 100) * 12 + (data.first % 100) - 1;
      }
    } catch (err) {
      values = null;
    }
    const known = values ? values.filter((v) => v > 0) : [];
    const logMin = values ? Math.log(Math.min(...known)) : 0;
    const logSpan = values ? Math.log(Math.max(...known)) - logMin : 1;
    const last = values ? values.length - 1 : 0;

    let cols = 0;
    let rows = 0;
    let cell = 8;
    let heights = [];
    let flowers = [];
    let month = last;
    let reading = false;
    let tick = 0;

    // Column -> the last month of its stretch, and back.
    const monthAt = (x) => Math.max(0, Math.min(last, Math.floor(((x + 1) * values.length) / cols) - 1));
    const columnOf = (m) => Math.min(cols - 1, Math.floor((m * cols) / values.length));
    // The rate of a month, or the nearest earlier one that has a rate.
    const rate = (m) => {
      let i = m;
      while (i > 0 && !(values[i] > 0)) i--;
      return values[i] > 0 ? values[i] : known[0];
    };
    const label = (m) => MONTHS[(firstMonth + m) % 12] + " " + Math.floor((firstMonth + m) / 12);

    function layout() {
      const width = view.clientWidth;
      const height = view.clientHeight;
      if (!width || !height) return;
      cell = width < 560 ? 6 : 8;
      cols = Math.ceil(width / cell);
      rows = Math.ceil(height / cell);
      canvas.width = cols;
      canvas.height = rows;
      canvas.style.width = cols * cell + "px";
      canvas.style.height = rows * cell + "px";

      // The hill takes the band from 12% to 78% of the height, as the still
      // outline from pixel.lua does.
      const low = Math.round(rows * 0.12);
      const high = Math.round(rows * 0.78);
      heights = [];
      for (let x = 0; x < cols; x++) {
        const share = values
          ? (Math.log(rate(monthAt(x))) - logMin) / logSpan
          : 0.3 * (x / cols) + 0.04 * Math.sin(x / 6); // no data: a slope that claims nothing
        heights.push(low + Math.round((high - low) * share));
      }

      // Flowers stand where the ground is level.
      flowers = [];
      for (let x = 4, k = 0; x < cols - 8; k++) {
        const h = hash(k);
        const level = Math.abs(heights[x] - heights[x - 1]) <= 1 && Math.abs(heights[x + 1] - heights[x]) <= 1;
        const kind = [0, 0, 1, 2][h % 4];
        if (level) flowers.push({ x, kind, colour: (h >>> 3) % 3, tall: kind === 2 ? 1 : 2 + ((h >>> 6) % 2) });
        x += 5 + ((h >>> 9) % 7);
      }
      draw();
    }

    function draw() {
      if (!cols) return;
      const night = document.body.classList.contains("quarto-dark");
      const P = night ? NIGHT : DAY;
      const image = ctx.createImageData(cols, rows);
      const put = (x, y, c) => {
        if (x < 0 || y < 0 || x >= cols || y >= rows) return;
        const i = (y * cols + x) * 4;
        image.data[i] = c[0];
        image.data[i + 1] = c[1];
        image.data[i + 2] = c[2];
        image.data[i + 3] = 255;
      };
      const sky = (x, y) => banded(P.sky, y / rows, x, y);
      const disc = (cx, cy, r, plot) => {
        for (let dy = -r; dy <= r; dy++) {
          const half = Math.floor(Math.sqrt((r + 0.5) * (r + 0.5) - dy * dy));
          for (let dx = -half; dx <= half; dx++) plot(cx + dx, cy + dy);
        }
      };
      const head = (shape, x, y, petal, heart) => {
        for (let j = 0; j < 9; j++) {
          if (shape[j]) put(x - 1 + (j % 3), y + Math.floor(j / 3), shape[j] === 2 ? heart : petal);
        }
      };

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) put(x, y, sky(x, y));
      }

      // Stars: most of them faint, one in four bright, and now and then one blinks.
      if (night) {
        const count = Math.round((cols * rows) / 150);
        for (let k = 0; k < count; k++) {
          const h = hash(k + 77);
          const blink = !still && ((tick >> 2) + k * 5) % 9 === 0;
          const bright = k % 4 === 0;
          put(h % cols, (h >>> 9) % Math.round(rows * 0.62), bright !== blink ? P.star : P.starDim);
        }
      }

      // Sun, or a moon with a bite out of it.
      const cx = Math.round(cols * (cols < 80 ? 0.72 : 0.52));
      const cy = Math.round(rows * 0.27);
      const r = cell === 8 ? 5 : 4;
      disc(cx, cy, r, (x, y) => put(x, y, P.disc));
      if (night) disc(cx + 3, cy - 2, r, (x, y) => put(x, y, sky(x, y)));

      // Clouds drift left, each at its own pace, and pass behind the hill.
      CLOUDS.forEach((shape, i) => {
        const span = cols + 16;
        const start = Math.round(cols * [0.16, 0.7, 0.92][i]);
        const top = Math.round(rows * [0.34, 0.1, 0.2][i]);
        const left = ((((start - Math.floor(tick / [6, 9, 13][i])) % span) + span) % span) - 14;
        shape.forEach(([from, length], row) => {
          for (let k = 0; k < length; k++) {
            put(left + from + k, top + row, row === shape.length - 1 ? P.cloudShade : P.cloud);
          }
        });
      });

      for (let x = 0; x < cols; x++) {
        const top = rows - heights[x];
        for (let y = top; y < rows; y++) {
          const depth = y - top;
          put(x, y, depth === 0 ? P.grass : banded(P.hill, (depth - 1) / 36, x, y));
        }
      }

      // A breath of wind crosses the hill now and then and bends the flowers.
      const wind = still ? -99 : tick % (cols + 30);
      flowers.forEach((f) => {
        const base = rows - heights[f.x] - 1;
        const lean = Math.abs(f.x - wind) < 3 ? 1 : 0;
        for (let k = 0; k < f.tall; k++) put(f.x, base - k, P.stem);
        head(HEADS[f.kind], f.x + lean, base - f.tall - 2, P.petals[f.colour], P.hearts[f.colour]);
      });

      // The month being read: a white flower, with a dotted line while reading.
      if (values) {
        const x = Math.max(1, Math.min(cols - 3, columnOf(month)));
        const base = rows - heights[x] - 1;
        if (reading) for (let y = base - 7; y > 0; y -= 2) put(x, y, P.mark);
        put(x, base, P.mark);
        put(x, base - 1, P.mark);
        head(PLUS, x, base - 4, P.mark, P.markHeart);
      }

      ctx.putImageData(image, 0, 0);
    }

    function read(m, active) {
      month = Math.max(0, Math.min(last, m));
      reading = active;
      const has = values[month] > 0;
      const text = has ? number.format(values[month]) : "no rate";
      if (valueEl) valueEl.textContent = text;
      if (whenEl) whenEl.textContent = label(month);
      view.setAttribute("aria-valuenow", String(month));
      view.setAttribute("aria-valuetext", label(month) + ": " + text + (has ? " rials for one US dollar" : ""));
      draw();
    }

    if (values) {
      const columnAt = (event) => {
        const box = canvas.getBoundingClientRect();
        return Math.max(0, Math.min(cols - 1, Math.floor((event.clientX - box.left) / cell)));
      };
      view.addEventListener("pointermove", (event) => read(monthAt(columnAt(event)), true));
      view.addEventListener("pointerdown", (event) => read(monthAt(columnAt(event)), true));
      view.addEventListener("pointerleave", (event) => {
        if (event.pointerType === "mouse") read(last, false);
      });
      view.addEventListener("blur", () => read(last, false));
      view.addEventListener("keydown", (event) => {
        const jump = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 }[event.key];
        if (jump) read(month + jump, true);
        else if (event.key === "Home") read(0, true);
        else if (event.key === "End") read(last, true);
        else return;
        event.preventDefault();
      });
    }

    layout();
    if ("ResizeObserver" in window) new ResizeObserver(layout).observe(view);
    else window.addEventListener("resize", layout);

    // Day turns to night when the colour scheme changes.
    new MutationObserver(draw).observe(document.body, { attributes: true, attributeFilter: ["class"] });

    // Four frames a second, and only while the landscape is on screen.
    if (!still) {
      let timer = 0;
      let onScreen = true;
      const run = () => {
        const wanted = onScreen && !document.hidden;
        if (wanted && !timer) {
          timer = window.setInterval(() => {
            tick++;
            draw();
          }, 250);
        } else if (!wanted && timer) {
          window.clearInterval(timer);
          timer = 0;
        }
      };
      if ("IntersectionObserver" in window) {
        new IntersectionObserver((entries) => {
          onScreen = entries.some((entry) => entry.isIntersecting);
          run();
        }).observe(view);
      }
      document.addEventListener("visibilitychange", run);
      run();
    }
  }

  /* ---------------------------------------------------------------- */
  /* Portrait: 48 by 48 pixels in six shades, dark to light.           */
  /* ---------------------------------------------------------------- */

  function initAvatar(box) {
    const img = box.querySelector("img");
    if (!img) return;
    const SIZE = 48;
    const FINE = 4; // each art pixel is the mean of 4 by 4 pixels of the photo
    // The crop of the stylesheet (styles/home.scss): object-position 50% 18%,
    // then enlarged 1.25 times around the point at 50% 24%.
    const ZOOM = 1.25;
    const RAMP = ["#1f1f29", "#17507a", "#0081c0", "#41a1cf", "#b9def0", "#fefffc"].map(rgb);

    const paint = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) return;
      const side = Math.min(w, h);
      const big = SIZE * FINE;
      const work = document.createElement("canvas");
      work.width = work.height = big;
      const wctx = work.getContext("2d", { willReadFrequently: true });
      wctx.imageSmoothingQuality = "high";
      const part = side / ZOOM;
      const left = (w - side) / 2 + (side - part) * 0.5;
      const top = (h - side) * 0.18 + (side - part) * 0.24;
      wctx.drawImage(img, left, top, part, part, 0, 0, big, big);

      let source;
      try {
        source = wctx.getImageData(0, 0, big, big).data;
      } catch (err) {
        return; // the photo stays as it is
      }
      const grey = new Float32Array(SIZE * SIZE);
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          let sum = 0;
          for (let j = 0; j < FINE; j++) {
            for (let i = 0; i < FINE; i++) {
              const p = ((y * FINE + j) * big + x * FINE + i) * 4;
              sum += 0.299 * source[p] + 0.587 * source[p + 1] + 0.114 * source[p + 2];
            }
          }
          grey[y * SIZE + x] = sum / (FINE * FINE);
        }
      }
      // Stretch the tones between the darkest and the lightest 1%.
      const sorted = Array.from(grey).sort((a, b) => a - b);
      const dark = sorted[Math.floor(sorted.length * 0.01)];
      const light = sorted[Math.floor(sorted.length * 0.99)];

      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = SIZE;
      canvas.className = "avatar-art";
      canvas.setAttribute("aria-hidden", "true");
      const ctx = canvas.getContext("2d");
      const image = ctx.createImageData(SIZE, SIZE);
      for (let i = 0; i < grey.length; i++) {
        const t = Math.max(0, Math.min(1, (grey[i] - dark) / (light - dark || 1)));
        const c = RAMP[Math.round(t * (RAMP.length - 1))];
        image.data[i * 4] = c[0];
        image.data[i * 4 + 1] = c[1];
        image.data[i * 4 + 2] = c[2];
        image.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      img.parentNode.appendChild(canvas);
    };

    if (img.complete && img.naturalWidth) paint();
    else img.addEventListener("load", paint, { once: true });
    // A tap keeps the photo; another tap brings the pixels back.
    box.addEventListener("click", () => box.classList.toggle("is-photo"));
  }

  const start = () => {
    document.querySelectorAll("[data-scene]").forEach(initScene);
    document.querySelectorAll(".hero-avatar").forEach(initAvatar);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
