/* ==========================================================================
   likuicat · GitHub Pages 个人主页
   1) 读取 picture/config.json → 把遮罩颜色/深浅、背景图透明度、模糊、卡片透明度
      等参数写到 CSS 变量上；背景图按 config.image（auto 时读 picture/manifest.json）加载
   2) 读取 data/stats.json（由 GitHub Actions 每日更新）填充数据条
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

  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    var p = cfg.photo || {};
    var o = cfg.overlay || {};
    var t = cfg.text || {};

    // 背景图本身
    setVar("--photo-opacity", p.opacity);
    if (p.blur !== undefined) setVar("--photo-blur", Number(p.blur) + "px");
    setVar("--photo-brightness", p.brightness);
    setVar("--photo-saturation", p.saturation);
    setVar("--photo-scale", p.scale);
    setVar("--bg-pos", p.position);

    // 遮罩颜色 / 深浅
    setVar("--overlay-color", o.color);
    setVar("--overlay-opacity", o.opacity);

    // 毛玻璃卡片
    setVar("--card-opacity", t.cardOpacity);
    if (t.cardBlur !== undefined) setVar("--card-blur", Number(t.cardBlur) + "px");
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

  function loadStats() {
    return fetch("./data/stats.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) {
        if (!s) return;
        var fmt = function (n) {
          return n === null || n === undefined ? "—" : Number(n).toLocaleString("en-US");
        };
        var set = function (id, v) { var el = $(id); if (el) el.textContent = fmt(v); };
        set("statStars", s.stars);
        set("statCommits", s.commits);
        set("statContrib", s.contributions);
        set("statStreak", s.streak);
        var upd = $("updatedAt");
        if (upd) upd.textContent = s.updatedAt ? "更新于 " + s.updatedAt + " · 每日自动刷新" : "数据每日自动刷新";
      })
      .catch(function () { /* 保持 — 占位 */ });
  }

  var yearEl = $("year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // —— 读取配置并应用（背景图 + 遮罩 + 卡片参数）——
  fetch("./picture/config.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .catch(function () { return null; })
    .then(function (cfg) {
      applyConfig(cfg);
      return applyBackgroundImage(cfg);
    });

  // —— 数据条 ——
  loadStats();
})();
