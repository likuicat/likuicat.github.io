/* ==========================================================================
   likuicat · GitHub Pages 个人主页
   1) 读取 picture/config.json → 把 overlay.*、photo.*、veil.opacity 写到 CSS 变量；
      背景图按 config.image（auto 时读 picture/manifest.json）加载
   2) 读取 data/stats.json（由 GitHub Actions 每日更新）填充数据条与更新日期
   3) 第二屏「贡献贪吃蛇」：读取 data/contributions.json，用 canvas 画 53×7 热力图，
      让一条 4 节小蛇沿蛇形路径自动游走、吃掉贡献格
   任何一步失败都不影响页面基本显示（CSS 里已有默认值）。
   ========================================================================== */
(function () {
  "use strict";

  var root = document.documentElement;
  var $ = function (id) { return document.getElementById(id); };

  function setVar(name, value) {
    if (value !== undefined && value !== null && value !== "") {
      root.style.setProperty(name, String(value));
    }
  }

  /* ---------------------------- 配置与背景图 ---------------------------- */

  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    var p = cfg.photo || {};
    var o = cfg.overlay || {};
    var v = cfg.veil || {};

    setVar("--photo-opacity", p.opacity);
    if (p.blur !== undefined) setVar("--photo-blur", Number(p.blur) + "px");
    setVar("--photo-brightness", p.brightness);
    setVar("--photo-saturation", p.saturation);
    setVar("--photo-scale", p.scale);
    setVar("--bg-pos", p.position);

    setVar("--overlay-color", o.color);
    setVar("--overlay-opacity", o.opacity);

    setVar("--veil-opacity", v.opacity);
  }

  function firstImageFromManifest() {
    return fetch("./picture/manifest.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (m) {
        return m && Array.isArray(m.images) && m.images.length ? m.images[0] : null;
      })
      .catch(function () { return null; });
  }

  function applyBackgroundImage(cfg) {
    var wanted = cfg && typeof cfg.image === "string" && cfg.image !== "auto" ? cfg.image : null;
    var pick = wanted
      ? Promise.resolve(wanted)
      : firstImageFromManifest().then(function (name) { return name || "图片1.png"; });

    return pick.then(function (name) {
      var url = "./picture/" + encodeURIComponent(name);
      // 预加载成功后再切换，避免闪白
      return new Promise(function (resolve) {
        var probe = new Image();
        probe.onload = function () {
          var bg = $("bg");
          if (bg) bg.style.backgroundImage = 'url("' + url + '")';
          resolve();
        };
        probe.onerror = function () { resolve(); };
        probe.src = url;
      });
    });
  }

  /* ---------------------------- 数据条 ---------------------------- */

  function loadStats() {
    return fetch("./data/stats.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) {
        if (!s) return null;
        var fmt = function (n) {
          return n === null || n === undefined ? "—" : Number(n).toLocaleString("en-US");
        };
        var set = function (id, v) { var el = $(id); if (el) el.textContent = fmt(v); };
        set("statStars", s.stars);
        set("statCommits", s.commits);
        set("statContrib", s.contributions);
        set("statStreak", s.streak);
        var upd = $("updatedAt");
        if (upd) upd.textContent = "数据更新于 " + (s.updatedAt || "—");
        return s;
      })
      .catch(function () { return null; });
  }

  /* ---------------------------- 贡献贪吃蛇 ---------------------------- */

  function initSnake(statsPromise) {
    var canvas = $("snakeCanvas");
    if (!canvas) return;
    var wrap = canvas.parentElement;
    var ctx = canvas.getContext("2d");
    if (!wrap || !ctx) return;
    var toggle = $("snakeToggle");
    var metaEl = $("snakeMeta");

    var COLS = 53;
    var ROWS = 7;
    var N = COLS * ROWS;
    var SNAKE_LEN = 4;
    var STEP_MS = 120;
    var REST_MS = 1600;

    var HEAT = ["#f1e9d6", "#c9e0ef", "#8fbcd8", "#5794bd", "#2e6f9e"];
    var INK = "#2b2a26";
    var EYE = "#fffdf6";
    var FAINT = "#8b8473";
    var MONO = '"SF Mono", "Cascadia Code", Consolas, "DejaVu Sans Mono", "Courier New", monospace';
    var reduceMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    var reduceMotionNow = function () { return !!(reduceMotion && reduceMotion.matches); };

    // 蛇形路径：逐列扫描，偶数列从上到下，奇数列从下到上
    var path = new Uint16Array(N);
    for (var pc = 0, pp = 0; pc < COLS; pc++) {
      for (var pi = 0; pi < ROWS; pi++) {
        var prow = pc % 2 === 0 ? pi : ROWS - 1 - pi;
        path[pp++] = pc * ROWS + prow;
      }
    }

    var levels = new Uint8Array(N);   // 原始档位，用于重置
    var foods = new Uint8Array(N);    // 当前剩余食物，吃掉置 0
    var dates = new Array(N);         // 每格对应的日期（用于月份标签）
    var monthLabels = [];

    // 单一状态机：'static' | 'running' | 'resting' | 'paused'
    var state = "static";
    var pausedFrom = "running";
    var autoPaused = false;
    var restUntil = 0;
    var restRemain = 0;
    var acc = 0;
    var headPos = SNAKE_LEN - 1;
    var lastTs = 0;
    var rafId = 0;
    var inView = false;
    var pageVisible = !document.hidden;
    var ready = false;
    var metrics = null;
    var statsData = null;
    var contribUpdatedAt = null;

    /* ---------- 状态机 ---------- */

    function syncToggle() {
      if (toggle) toggle.textContent = state === "paused" ? "继续" : "暂停";
    }

    function startLoop() {
      if (rafId || reduceMotionNow()) return;
      lastTs = 0;
      rafId = window.requestAnimationFrame(frame);
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function reset() {
      foods.set(levels);
      headPos = SNAKE_LEN - 1;
      acc = 0;
      restUntil = 0;
      restRemain = 0;
      pausedFrom = "running";
      autoPaused = false;
      state = "running";
    }

    function start() {
      if (state !== "static" || !ready || reduceMotionNow() || document.hidden || !inView) return;
      reset();
      lastTs = 0;
      syncToggle();
      draw();
      startLoop();
    }

    function advance(now) {
      headPos += 1;
      var cell = path[headPos];
      if (foods[cell] > 0) foods[cell] = 0;
      if (headPos >= N - 1) {
        state = "resting";
        restUntil = now + REST_MS;
      }
    }

    function frame(now) {
      rafId = 0;
      if (state !== "running" && state !== "resting") return;
      if (lastTs === 0) lastTs = now;
      var dt = Math.min(now - lastTs, 100);
      lastTs = now;

      if (state === "running") {
        acc += dt;
        while (acc >= STEP_MS && state === "running") {
          advance(now);
          acc -= STEP_MS;
          if (state !== "running") break;
        }
      }
      if (state === "resting" && now >= restUntil) {
        reset();
      }

      draw();
      if (state === "running" || state === "resting") {
        rafId = window.requestAnimationFrame(frame);
      }
    }

    function pause(auto) {
      if (state !== "running" && state !== "resting") return;
      if (state === "resting") restRemain = Math.max(0, restUntil - performance.now());
      pausedFrom = state;
      autoPaused = !!auto;
      state = "paused";
      acc = 0;
      lastTs = 0;
      stopLoop();
      syncToggle();
    }

    function resume() {
      if (state !== "paused") return;
      state = pausedFrom || "running";
      if (state === "resting") restUntil = performance.now() + restRemain;
      pausedFrom = "running";
      autoPaused = false;
      acc = 0;
      lastTs = 0;
      syncToggle();
      draw();
      startLoop();
    }

    function onToggle() {
      if (!ready || reduceMotionNow()) return;
      if (state === "paused") {
        resume();
      } else if (state === "running" || state === "resting") {
        pause(false);
      } else {
        start();
      }
    }

    function onVisibilityChange() {
      pageVisible = !document.hidden;
      if (!pageVisible) {
        if (state === "running" || state === "resting") pause(true);
      } else if (state === "paused" && autoPaused && inView) {
        resume();
      } else if (state === "static" && inView) {
        start();
      }
    }

    function onIntersect(entries) {
      var entry = entries[entries.length - 1];
      inView = entry.isIntersecting;
      if (inView) {
        if (state === "paused" && autoPaused && pageVisible) {
          resume();
        } else if (state === "static") {
          start();
        }
      } else if (state === "running" || state === "resting") {
        pause(true);
      }
    }

    /* ---------- 数据 ---------- */

    function levelFromCount(count) {
      if (!count || count <= 0) return 0;
      if (count <= 2) return 1;
      if (count <= 4) return 2;
      if (count <= 8) return 3;
      return 4;
    }

    function loadContributions() {
      return fetch("./data/contributions.json", { cache: "no-cache" })
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        })
        .then(function (payload) {
          if (!payload || !Array.isArray(payload.days)) throw new Error("贡献日历数据格式错误");
          var days = payload.days
            .filter(function (d) { return d && typeof d.date === "string"; })
            .slice()
            .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
          if (days.length > N) days = days.slice(days.length - N);
          var offset = N - days.length; // 不足 371 天时在开头补 0，保住最近的日期
          for (var i = 0; i < N; i++) {
            var src = days[i - offset];
            if (!src) continue;
            dates[i] = src.date;
            var count = Number(src.count);
            if (!isFinite(count)) count = 0;
            var level = src.level === null || src.level === undefined ? NaN : Number(src.level);
            if (!isFinite(level)) level = levelFromCount(count);
            levels[i] = Math.max(0, Math.min(4, Math.round(level)));
          }
          return payload;
        });
    }

    function computeMonthLabels() {
      monthLabels = [];
      for (var c = 0; c < COLS; c++) {
        for (var r = 0; r < ROWS; r++) {
          var ds = dates[c * ROWS + r];
          if (!ds) continue;
          if ((c === 0 && r === 0) || ds.slice(8, 10) === "01") {
            monthLabels.push({ col: c, text: parseInt(ds.slice(5, 7), 10) + "月" });
            break;
          }
        }
      }
    }

    function updateMeta() {
      if (!metaEl) return;
      var s = statsData || {};
      var parts = [];
      var hasContrib = s.contributions !== null && s.contributions !== undefined;
      var hasStreak = s.streak !== null && s.streak !== undefined;
      parts.push("近一年 " + (hasContrib ? Number(s.contributions).toLocaleString("en-US") : "—") + " 次贡献");
      parts.push("连续 " + (hasStreak ? Number(s.streak) : "—") + " 天");
      var upd = s.updatedAt || contribUpdatedAt;
      parts.push("更新于 " + (upd || "—"));
      metaEl.textContent = parts.join(" · ");
    }

    /* ---------- 绘制 ---------- */

    function measure() {
      var W = Math.floor(wrap.clientWidth);
      if (!W) return null;
      var leftPad = 26;
      var topPad = 20;
      var gap = 3;
      var cell = Math.floor((W - leftPad - gap * (COLS - 1)) / COLS);
      if (cell < 7) {
        gap = 1;
        cell = Math.floor((W - leftPad - gap * (COLS - 1)) / COLS);
      }
      if (cell < 1) cell = 1;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var H = topPad + ROWS * cell + (ROWS - 1) * gap + 4;
      return { W: W, H: H, cell: cell, gap: gap, leftPad: leftPad, topPad: topPad, dpr: dpr };
    }

    function layout() {
      var next = measure();
      if (!next) return;
      var prev = metrics;
      metrics = next;
      if (!prev || prev.W !== next.W || prev.dpr !== next.dpr) {
        canvas.style.height = next.H + "px";
        canvas.width = Math.round(next.W * next.dpr);
        canvas.height = Math.round(next.H * next.dpr);
      }
      ctx.setTransform(next.dpr, 0, 0, next.dpr, 0, 0);
      draw();
    }

    function drawSnake(m) {
      var cell = m.cell;
      var gap = m.gap;
      var step = cell + gap;
      var sizes = [1, 0.86, 0.86, 0.72]; // 头、身、身、尾

      var parts = [];
      for (var k = 0; k < SNAKE_LEN; k++) {
        var pos = headPos - k;
        if (pos < 0) break;
        var idx = path[pos];
        parts.push({ col: Math.floor(idx / ROWS), row: idx % ROWS });
      }
      if (!parts.length) return;

      // 尾 → 头
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        var s = cell * sizes[i];
        var cx = m.leftPad + p.col * step + cell / 2;
        var cy = m.topPad + p.row * step + cell / 2;
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.roundRect(cx - s / 2, cy - s / 2, s, s, Math.max(1, s * 0.28));
        ctx.fill();
      }

      // 蛇头两只纸白小圆眼，朝移动方向前方两侧
      var head = parts[0];
      var prev = parts[1] || { col: head.col - 1, row: head.row };
      var dc = head.col - prev.col;
      var dr = head.row - prev.row;
      if (dc === 0 && dr === 0) dc = 1;
      var hx = m.leftPad + head.col * step + cell / 2;
      var hy = m.topPad + head.row * step + cell / 2;
      var fwd = cell * 0.17;
      var side = cell * 0.21;
      var er = Math.max(0.8, cell * 0.1);
      ctx.fillStyle = EYE;
      for (var sgn = -1; sgn <= 1; sgn += 2) {
        var ex = hx + dc * fwd + (-dr) * side * sgn;
        var ey = hy + dr * fwd + dc * side * sgn;
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function draw() {
      if (!metrics) return;
      var m = metrics;
      var cell = m.cell;
      var gap = m.gap;
      var step = cell + gap;

      ctx.clearRect(0, 0, m.W, m.H);

      // 所有格子（被吃掉的格子即空格色）
      var radius = Math.max(1, gap * 0.9);
      for (var c = 0; c < COLS; c++) {
        var x = m.leftPad + c * step;
        for (var r = 0; r < ROWS; r++) {
          var idx = c * ROWS + r;
          var y = m.topPad + r * step;
          ctx.fillStyle = HEAT[foods[idx]] || HEAT[0];
          ctx.beginPath();
          ctx.roundRect(x, y, cell, cell, radius);
          ctx.fill();
        }
      }

      // 标签：周一 / 周三 / 周五
      ctx.font = "11px " + MONO;
      ctx.fillStyle = FAINT;
      ctx.textBaseline = "middle";
      ctx.textAlign = "right";
      var rowLabels = { 1: "一", 3: "三", 5: "五" };
      for (var rr in rowLabels) {
        var ry = m.topPad + Number(rr) * step + cell / 2;
        ctx.fillText(rowLabels[rr], m.leftPad - 7, ry);
      }

      // 标签：月份（在每月第一列处显示，空间不够时跳过避免重叠）
      ctx.textAlign = "left";
      var labelY = Math.max(8, m.topPad - 12);
      var labels = monthLabels;
      // 第一列是上个月的残周且紧挨下个月标签时，优先保留下个月
      if (labels.length > 1) {
        var firstW = ctx.measureText(labels[0].text).width;
        var firstX = m.leftPad + labels[0].col * step;
        var nextX = m.leftPad + labels[1].col * step;
        if (nextX < firstX + firstW + 4) labels = labels.slice(1);
      }
      var labelRight = -Infinity;
      for (var mi = 0; mi < labels.length; mi++) {
        var label = labels[mi];
        var tw = ctx.measureText(label.text).width;
        var mx = m.leftPad + label.col * step;
        if (mx < labelRight + 4) continue;
        if (mx + tw > m.W) break;
        ctx.fillText(label.text, mx, labelY);
        labelRight = mx + tw;
      }

      if (state !== "static" && ready) drawSnake(m);
    }

    /* ---------- 初始化 ---------- */

    function bindSize() {
      layout();
      if (typeof ResizeObserver === "function") {
        var ro = new ResizeObserver(function () { layout(); });
        ro.observe(wrap);
      } else {
        window.addEventListener("resize", layout);
      }
    }

    function bindMotionPreference() {
      if (!reduceMotion || !reduceMotion.addEventListener) return;
      reduceMotion.addEventListener("change", function () {
        if (reduceMotionNow()) {
          stopLoop();
          state = "static";
          pausedFrom = "running";
          autoPaused = false;
          foods.set(levels);
          if (toggle) toggle.hidden = true;
          syncToggle();
          draw();
        } else if (ready) {
          if (toggle) toggle.hidden = false;
          if (inView && pageVisible) start();
        }
      });
    }

    if (toggle) toggle.addEventListener("click", onToggle);
    syncToggle();
    bindMotionPreference();

    Promise.resolve(statsPromise).then(function (s) {
      statsData = s;
      updateMeta();
    });

    loadContributions()
      .then(function (payload) {
        contribUpdatedAt = payload.updatedAt || null;
        ready = true;
        computeMonthLabels();
        updateMeta();
        foods.set(levels);
        bindSize();
        document.addEventListener("visibilitychange", onVisibilityChange);
        var hasIO = typeof IntersectionObserver === "function";
        if (hasIO) {
          new IntersectionObserver(onIntersect, { threshold: 0.15 }).observe(canvas);
        } else {
          inView = true;
        }
        if (reduceMotionNow()) {
          if (toggle) toggle.hidden = true;
          return;
        }
        if (!hasIO) start();
      })
      .catch(function () {
        // 加载失败：画 371 个空格子的静态图，隐藏暂停按钮，不阻塞其他部分
        ready = false;
        updateMeta();
        if (toggle) toggle.hidden = true;
        bindSize();
      });
  }

  /* ---------------------------- 启动 ---------------------------- */

  var yearEl = $("year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // 读取配置并应用（背景图 + 遮罩 + 纸色渐变遮罩浓度）
  fetch("./picture/config.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .catch(function () { return null; })
    .then(function (cfg) {
      applyConfig(cfg);
      return applyBackgroundImage(cfg);
    });

  var statsPromise = loadStats();
  initSnake(statsPromise);
})();
