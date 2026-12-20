# likuicat.github.io

个人独立主页（GitHub Pages）— 全屏二次元插画 + 暖纸色文字遮罩 + 第二屏「贡献贪吃蛇」，所有访客直接访问即可看到，无需安装任何浏览器脚本。

访问地址：<https://likuicat.github.io>

## 页面结构

- 第一屏 `.hero`：全屏插画作背景（人物在左，纸色渐变遮罩在右），右侧依次是名字、副题、身份关键词、技术栈、GitHub 数据条和入口链接。
- 第二屏 `.snake-section`：把 `data/contributions.json` 里近一年的 53 周 × 7 天贡献画成热力图，一条 4 节小蛇沿蛇形路径自动游走，吃掉有贡献的格子，走完后停顿 1.6 秒重新开始。支持暂停/继续；离开视口、切换标签页自动暂停；系统开启「减少动态效果」时只显示静态热力图。

## 换背景图

把新图片放进 `picture/` 目录（支持 png / jpg / jpeg / webp）并替换 `图片1.png` 即可；也可以放多张并在 `picture/config.json` 的 `"image"` 里填写文件名（`"auto"` 表示自动取 `picture/` 下第一张，由 Actions 生成的 `manifest.json` 决定）。push 后 Actions 会自动刷新 `manifest.json`。

## 调参（`picture/config.json`，改完刷新网页即生效，无需重新构建）

```json
{
  "image": "auto",
  "overlay": { "color": "#1e2a4a", "opacity": 0.2 },
  "photo": { "opacity": 1, "blur": 0, "brightness": 1, "saturation": 1, "scale": 1, "position": "50% 35%" },
  "veil": { "opacity": 0.96 }
}
```

- 遮罩颜色 → `overlay.color`；遮罩深浅 → `overlay.opacity`
- 背景图透明度 → `photo.opacity`；模糊 / 亮度 / 饱和度 / 缩放 / 焦点位置 → `photo.blur / brightness / saturation / scale / position`
- 第一屏右侧纸色渐变遮罩浓度 → `veil.opacity`（默认 0.96，越小插画透出越多；手机端用同一数值控制自下而上的纸色渐变）
- 旧的 `text.cardOpacity` / `text.cardBlur`（毛玻璃卡片）已废弃，不再读取

## 数据条与贡献日历

- `data/stats.json`：Stars · Commits · 近一年贡献 · 连续天数 · updatedAt，用于第一屏数据条、更新日期和第二屏状态行。
- `data/contributions.json`：`{ "updatedAt": "YYYY-MM-DD", "days": [{ "date", "count", "level" }, ...] }`，固定 371 条（53 周 × 7 天，以今天所在周的周日为最后一列起点往前 52 周，未来日期填 0），供第二屏热力图与贪吃蛇使用。
- 两份数据都由 `.github/workflows/update-data.yml` 每天北京时间 8 点自动更新，也可在 Actions 页面手动触发 `Update Site Data`。抓取失败时保留旧数据；`data/contributions.json` 不存在时会写入一份全 0 占位（带 `"stale": true`）。
