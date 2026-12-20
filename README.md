# likuicat.github.io

个人独立主页（GitHub Pages）— 全屏二次元背景 + 毛玻璃卡片，所有访客直接访问即可看到，无需安装任何浏览器脚本。

访问地址：<https://likuicat.github.io>

## 换背景图

把新图片放进 `picture/` 目录（支持 png / jpg / jpeg / webp）并替换 `图片1.png` 即可；也可以放多张并在 `picture/config.json` 的 `"image"` 里填写文件名（`"auto"` 表示自动取 `picture/` 下第一张，由 Actions 生成的 `manifest.json` 决定）。push 后 Actions 会自动刷新 `manifest.json`。

## 调参（`picture/config.json`，改完刷新网页即生效，无需重新构建）

```json
{
  "image": "auto",
  "overlay": { "color": "#1e2a4a", "opacity": 0.2 },
  "photo": { "opacity": 1, "blur": 0, "brightness": 1, "saturation": 1, "scale": 1, "position": "50% 35%" },
  "text": { "cardOpacity": 0.72, "cardBlur": 16 }
}
```

- 遮罩颜色 → `overlay.color`；遮罩深浅 → `overlay.opacity`
- 背景图透明度 → `photo.opacity`；模糊 / 亮度 / 饱和度 / 缩放 / 焦点位置 → `photo.blur / brightness / saturation / scale / position`
- 毛玻璃卡片透明度 / 模糊 → `text.cardOpacity / cardBlur`

## 数据条

`data/stats.json`（Stars · Commits · 近一年贡献 · 当前连续天数）由 `.github/workflows/update-data.yml` 每天北京时间 8 点自动更新，也可在 Actions 页面手动触发 `Update Site Data`。
