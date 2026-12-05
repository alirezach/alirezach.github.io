/* Behaviour for the components built by filters/site.lua.
   No dependencies. Every block checks for its own markup and leaves
   the page alone when it is not there. */
(() => {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SVG = "http://www.w3.org/2000/svg";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const number = new Intl.NumberFormat("en-US");

  const el = (name, attrs, parent) => {
    const node = document.createElementNS(SVG, name);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    if (parent) parent.appendChild(node);
    return node;
  };

  /* ---------------------------------------------------------------- */
  /* USD to rial chart: scrub to read a month, switch log and linear.  */
  /* ---------------------------------------------------------------- */

  function initUsd(figure) {
    const plot = figure.querySelector("[data-usd-plot]");
    const source = figure.querySelector("[data-usd-json]");
    const valueEl = figure.querySelector("[data-usd-value]");
    const whenEl = figure.querySelector("[data-usd-when]");
    if (!plot || !source || !valueEl || !whenEl) return;

    let data;
    try {
      data = JSON.parse(source.textContent);
    } catch (err) {
      return;
    }
    const points = (data.monthly || [])
      .map(([key, value]) => {
        const year = Math.floor(key / 100);
        const month = key % 100;
        return { year, month, value, t: year + (month - 1) / 12 };
      })
      .filter((p) => p.value > 0);
    if (points.length < 2) return;

    const rest = { value: valueEl.textContent, when: whenEl.textContent };
    const first = points[0];
    const last = points[points.length - 1];
    const vMax = Math.max(...points.map((p) => p.value));
    const vMin = Math.min(...points.map((p) => p.value));

    // Log domain: a little air below the lowest and above the highest value.
    const logLo = Math.log10(vMin * 0.6);
    const logHi = Math.log10(vMax * 1.9);
    const logTicks = [];
    for (let e = Math.ceil(logLo); e <= Math.floor(logHi); e++) logTicks.push(10 ** e);

    // Linear domain: zero to a round number above the highest value.
    const rough = vMax / 3;
    const pow = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough);
    const linHi = Math.ceil((vMax * 1.04) / step) * step;
    const linTicks = [];
    for (let v = step; v <= linHi + 1; v += step) linTicks.push(v);

    const short = (v) => {
      if (v >= 1e6) return number.format(v / 1e6) + " million";
      return number.format(v);
    };

    const svg = el("svg", { "aria-hidden": "true", focusable: "false" }, plot);
    const gGridLog = el("g", { class: "usd-grid" }, svg);
    const gGridLin = el("g", { class: "usd-grid" }, svg);
    const gYears = el("g", { class: "usd-years" }, svg);
    const base = el("line", { class: "usd-base" }, svg);
    const area = el("path", { class: "usd-area" }, svg);
    const line = el("path", { class: "usd-line", pathLength: "1" }, svg);
    const gEnd = el("g", { class: "usd-end" }, svg);
    el("circle", { class: "usd-pulse", r: 5 }, gEnd);
    el("circle", { class: "usd-dot", r: 5 }, gEnd);
    const gCursor = el("g", { class: "usd-cursor", visibility: "hidden" }, svg);
    const cursorLine = el("line", {}, gCursor);
    const cursorDot = el("circle", { r: 4.5 }, gCursor);

    const pad = { top: 14, right: 14, bottom: 26, left: 0 };
    let width = 0;
    let height = 0;
    let mix = 1; // 1 = log scale, 0 = linear
    let active = -1;
    let frame = 0;

    const x = (t) => pad.left + ((t - first.t) / (last.t - first.t)) * (width - pad.left - pad.right);
    const yLog = (v) => {
      const f = (Math.log10(v) - logLo) / (logHi - logLo);
      return height - pad.bottom - f * (height - pad.top - pad.bottom);
    };
    const yLin = (v) => height - pad.bottom - (v / linHi) * (height - pad.top - pad.bottom);
    const y = (v) => mix * yLog(v) + (1 - mix) * yLin(v);

    function drawGrid(group, ticks, scale) {
      group.textContent = "";
      for (const v of ticks) {
        const py = Math.round(scale(v)) + 0.5;
        el("line", { x1: 0, x2: width, y1: py, y2: py }, group);
        const label = el("text", { x: 0, y: py - 5 }, group);
        label.textContent = short(v);
      }
    }

    function drawYears() {
      gYears.textContent = "";
      const every = width > 620 ? 5 : 10;
      for (let yr = Math.ceil(first.t / every) * every; yr <= last.t; yr += every) {
        const px = x(yr);
        if (px < 18 || px > width - 22) continue;
        const label = el("text", { x: px, y: height - 7, "text-anchor": "middle" }, gYears);
        label.textContent = yr;
      }
    }

    function drawSeries() {
      let d = "";
      for (let i = 0; i < points.length; i++) {
        d += (i ? "L" : "M") + x(points[i].t).toFixed(1) + " " + y(points[i].value).toFixed(1);
      }
      const floor = height - pad.bottom;
      line.setAttribute("d", d);
      area.setAttribute("d", d + "L" + x(last.t).toFixed(1) + " " + floor + "L" + x(first.t).toFixed(1) + " " + floor + "Z");
      gEnd.setAttribute("transform", "translate(" + x(last.t).toFixed(1) + " " + y(last.value).toFixed(1) + ")");
      gGridLog.style.opacity = mix;
      gGridLin.style.opacity = 1 - mix;
      if (active >= 0) placeCursor();
    }

    function layout() {
      width = Math.max(260, Math.round(plot.clientWidth));
      height = Math.round(Math.min(380, Math.max(230, width * 0.42)));
      svg.setAttribute("viewBox", "0 0 " + width + " " + height);
      svg.setAttribute("width", width);
      svg.setAttribute("height", height);
      plot.style.minHeight = height + "px";
      const floor = height - pad.bottom + 0.5;
      base.setAttribute("x1", 0);
      base.setAttribute("x2", width);
      base.setAttribute("y1", floor);
      base.setAttribute("y2", floor);
      drawGrid(gGridLog, logTicks, yLog);
      drawGrid(gGridLin, linTicks, yLin);
      drawYears();
      drawSeries();
    }

    function placeCursor() {
      const p = points[active];
      const px = x(p.t);
      cursorLine.setAttribute("x1", px);
      cursorLine.setAttribute("x2", px);
      cursorLine.setAttribute("y1", pad.top);
      cursorLine.setAttribute("y2", height - pad.bottom);
      cursorDot.setAttribute("cx", px);
      cursorDot.setAttribute("cy", y(p.value));
    }

    function setActive(index) {
      active = index;
      if (index < 0) {
        gCursor.setAttribute("visibility", "hidden");
        valueEl.textContent = rest.value;
        whenEl.textContent = rest.when;
        return;
      }
      const p = points[index];
      gCursor.setAttribute("visibility", "visible");
      placeCursor();
      valueEl.textContent = number.format(p.value);
      whenEl.textContent = MONTHS[p.month - 1] + " " + p.year + ", monthly average";
    }

    function nearest(clientX) {
      const box = svg.getBoundingClientRect();
      const px = ((clientX - box.left) / box.width) * width;
      const t = first.t + ((px - pad.left) / (width - pad.left - pad.right)) * (last.t - first.t);
      let lo = 0;
      let hi = points.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (points[mid].t < t) lo = mid;
        else hi = mid;
      }
      return Math.abs(points[lo].t - t) <= Math.abs(points[hi].t - t) ? lo : hi;
    }

    plot.addEventListener("pointermove", (event) => setActive(nearest(event.clientX)));
    plot.addEventListener("pointerdown", (event) => setActive(nearest(event.clientX)));
    plot.addEventListener("pointerleave", () => setActive(-1));
    plot.addEventListener("blur", () => setActive(-1));
    plot.addEventListener("keydown", (event) => {
      const jump = event.shiftKey ? 12 : 1;
      let next = active < 0 ? points.length - 1 : active;
      if (event.key === "ArrowLeft") next -= jump;
      else if (event.key === "ArrowRight") next += jump;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = points.length - 1;
      else if (event.key === "Escape") return setActive(-1);
      else return;
      event.preventDefault();
      setActive(Math.min(points.length - 1, Math.max(0, next)));
    });

    function tweenTo(target) {
      cancelAnimationFrame(frame);
      if (reducedMotion) {
        mix = target;
        drawSeries();
        return;
      }
      const from = mix;
      const started = performance.now();
      const duration = 520;
      const tick = (now) => {
        const k = Math.min(1, (now - started) / duration);
        const eased = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        mix = from + (target - from) * eased;
        drawSeries();
        if (k < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }

    figure.querySelectorAll("[data-scale]").forEach((button) => {
      button.addEventListener("click", () => {
        figure.querySelectorAll("[data-scale]").forEach((other) => {
          other.setAttribute("aria-pressed", String(other === button));
        });
        tweenTo(button.dataset.scale === "log" ? 1 : 0);
      });
    });

    layout();
    if ("ResizeObserver" in window) {
      new ResizeObserver(() => {
        if (Math.round(plot.clientWidth) !== width) layout();
      }).observe(plot);
    } else {
      window.addEventListener("resize", layout);
    }

    // Draw the line once, when the chart first scrolls into view.
    if (!reducedMotion && "IntersectionObserver" in window) {
      plot.classList.add("is-waiting");
      const seen = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          seen.disconnect();
          plot.classList.add("is-drawing");
          plot.classList.remove("is-waiting");
          setTimeout(() => plot.classList.remove("is-drawing"), 1800);
        },
        { threshold: 0.35 }
      );
      seen.observe(plot);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Web CV: focus filter (kept in the URL hash), timeline, printing.  */
  /* ---------------------------------------------------------------- */

  function initCv(root) {
    const chips = Array.from(root.querySelectorAll("[data-focus]"));
    const entries = Array.from(root.querySelectorAll(".cv-item"));
    const bars = Array.from(root.querySelectorAll(".tl-row"));
    const count = root.querySelector("[data-focus-count]");
    const names = chips.map((chip) => chip.dataset.focus);

    function matches(node, focus) {
      const tags = (node.dataset.tags || "").split(/\s+/).filter(Boolean);
      return focus === "all" || tags.length === 0 || tags.includes("study") || tags.includes(focus);
    }

    function apply(focus, remember) {
      if (!names.includes(focus)) focus = "all";
      let shown = 0;
      for (const node of entries) {
        const keep = matches(node, focus);
        node.hidden = !keep;
        if (keep) shown++;
      }
      for (const node of bars) node.hidden = !matches(node, focus);
      root.querySelectorAll(".cv-list").forEach((list) => {
        const section = list.closest("section");
        if (section) section.hidden = !Array.from(list.children).some((item) => !item.hidden);
      });
      for (const chip of chips) chip.setAttribute("aria-pressed", String(chip.dataset.focus === focus));
      if (count) count.textContent = focus === "all" ? "" : shown + " of " + entries.length + " entries";
      if (remember) {
        const url = focus === "all" ? location.pathname + location.search : "#" + focus;
        history.replaceState(null, "", url);
      }
    }

    for (const chip of chips) chip.addEventListener("click", () => apply(chip.dataset.focus, true));
    const fromHash = () => {
      const focus = location.hash.slice(1);
      if (names.includes(focus)) apply(focus, false);
    };
    window.addEventListener("hashchange", fromHash);
    fromHash();

    // Hovering a bar lights up its entry, and the other way round.
    const link = (a, b) => {
      const on = () => b.classList.add("is-lit");
      const off = () => b.classList.remove("is-lit");
      a.addEventListener("pointerenter", on);
      a.addEventListener("pointerleave", off);
      a.addEventListener("focusin", on);
      a.addEventListener("focusout", off);
    };
    for (const bar of bars) {
      const entry = document.getElementById(bar.dataset.target);
      if (!entry) continue;
      link(bar, entry);
      link(entry, bar);
    }

    root.querySelectorAll("[data-print]").forEach((button) => {
      button.addEventListener("click", () => window.print());
    });
  }

  /* ---------------------------------------------------------------- */
  /* Email address: not in the page source. The link carries it in     */
  /* scrambled form (see scramble() in filters/site.lua) and shows it  */
  /* once someone moves the pointer, touches, scrolls or presses a key. */
  /* ---------------------------------------------------------------- */

  function initMail(link) {
    const code = link.dataset.mail || "";
    if (!/^([0-9a-f]{2})+$/.test(code)) return;
    const signs = ["pointermove", "pointerdown", "touchstart", "keydown", "scroll", "focusin"];
    const options = { capture: true, passive: true };
    const reveal = () => {
      for (const sign of signs) window.removeEventListener(sign, reveal, options);
      let address = "";
      for (let i = code.length - 2; i >= 0; i -= 2) {
        address += String.fromCharCode(parseInt(code.slice(i, i + 2), 16));
      }
      link.href = "mailto:" + address;
      link.removeAttribute("data-mail");
      const label = link.querySelector("[data-mail-text]");
      if (label) label.textContent = address;
    };
    for (const sign of signs) window.addEventListener(sign, reveal, options);
  }

  const start = () => {
    document.querySelectorAll("[data-usd]").forEach(initUsd);
    document.querySelectorAll(".cv").forEach(initCv);
    document.querySelectorAll("[data-mail]").forEach(initMail);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
