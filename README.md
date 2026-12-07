# 星野图志

一本会翻开的书。

首页是一本摊开的实体书：封面翻开后，左页是序言，右页是目录。翻到下一页，文章散落在星雾里，一闪一闪——点一颗星，读一篇。

纯静态站点，构建产物直接托管，没有后端。

## 特性

- **书本首页**：封面、书脊、书签带、摊开双页，翻开有完整时间轴动画；背景是晨光观星台（拱窗、云、星轨、浮尘），纯 CSS 3D
- **文章星野**：文章按确定性散布成星图，可键盘/滚轮切换，选中后读取
- **文章页**：白纸浮在淡蓝天青桌面上的「纸页承续」版式，正文零装饰，蓝→绿相邻色相只出现在进度条与章节标记
- **深浅双主题**：晴空奶油（默认）/ 降饱和深钢蓝，令牌驱动，`localStorage` 记忆
- **无 JS 可读**：核心内容服务端渲染，动画与终端属于增强

## 本地运行

Windows 下双击：

- `dev.cmd` —— 启动本地预览（默认 <http://localhost:4321>）
- `build.cmd` —— 构建到 `dist/`

项目自带兼容的 Node 运行时（`.tools/node`，不纳入版本库）。若 `.tools` 丢失，装 Node.js 22.23.4+ 后用 `npm run dev` / `npm run build`。

## 写文章

在 `src/content/blog/` 下新建 `.md`：

```markdown
---
title: '文章标题'
description: '一句话简介，会显示为文章页导语'
pubDate: '2026-12-06'
updatedDate: '2026-12-08'   # 可选
---

正文从这里开始。
```

`pubDate` 决定排序。文章页会自动计算阅读时长（按正文 380 字/分钟）并渲染顶部进度条，不需要额外配置。

## 目录结构

```
src/
  components/   BookSpread（书本与 3D 场景）、StarDial（星野）、Footer、ThemeToggle
  layouts/      BlogPost（文章页）、OuterPage（书外独立页）
  pages/        index（书本首页）、blog、about、now、terminal、404
  styles/       global.css（全站令牌）、book-cover.css（封面装帧）
  scripts/      book-timeline（开场时间轴）、star-mist（星雾）、interactive（终端/主题）、reading-fuel
  content/      blog/*.md
public/         favicon、分享卡、旧路由归档页
```

## 设计系统

全站颜色来自 `src/styles/global.css` 顶部的令牌，改那里全站生效。

「晴空奶油」的分配是：白与天蓝打底占大头，钢蓝做结构与信号，嫩芽绿只点睛，奶油黄代替纯白添柔和。正文锚在深墨 `#1b3a4b`（对白 11.98:1），蓝绿相邻色相只在两处大面积出现——阅读进度条填充、章节标记，合计面积不到 1%。

深浅两套令牌分别定义在 `:root` 与 `:root[data-theme='dark']`，切换靠 `data-theme`，首屏脚本同步避免闪烁。

## 改哪里

| 要改什么 | 文件 |
| --- | --- |
| 站名、描述、署名、社交链接 | `src/consts.ts` |
| 域名（sitemap / RSS / canonical / 分享卡） | `astro.config.mjs` 的 `site` |
| 全站配色令牌 | `src/styles/global.css` 顶部 |
| 封面装帧与开场动画 | `src/styles/book-cover.css`、`src/scripts/book-timeline.ts` |
| 首页文案与目录 | `src/components/BookSpread.astro` |
| 终端命令与问候语 | `src/scripts/interactive.ts` |
| 关于 / 此刻页 | `src/pages/about.astro`、`src/pages/now.astro` |
| 分享卡图 | `public/og-default.png`（1200×630） |

## 部署

托管在 GitHub Pages 项目站点：**https://wan-shi-cheng.github.io/xingye-tuzhi/**

推送 `main` 即自动部署，由 `.github/workflows/deploy.yml` 完成构建与发布，不需要本地构建、也不需要手动发布：

```bash
git add -A && git commit -m "..." && git push
```

约 1–2 分钟后站点更新。构建日志在仓库的 Actions 页面。

三个配置点，改动时注意：

- `astro.config.mjs` 的 `site` 是 `https://wan-shi-cheng.github.io`，`base` 是 `/xingye-tuzhi`。站点挂在子路径下，内部链接必须经 `src/utils/paths.ts` 的 `url()` 加前缀，否则 404。
- 若将来迁到自定义域名或 `<user>.github.io` 根仓库，把 `base` 删掉即可，其余代码无需改动。
- CI 会先 `rm -f package-lock.json` 再 `npm install`。本地锁文件在 Windows 生成的，只记录 win32 版原生包（sharp / satteri），Linux runner 装不到；删锁重装让 npm 按平台重新解析。

## 注意

`public/` 下有三个目录是**旧路由的归档页**：`cover`、`blog/first-post`、`blog/using-mdx`。静态托管只覆盖不删除，旧页面删掉后线上仍能访问，所以用同名文件覆盖成归档提示（`noindex` + 跳回首页）。

因此**新文章不要用 `first-post` 或 `using-mdx` 这两个 slug**，会和归档页冲突。

## 技术栈

Astro 7 + MDX + RSS + Sitemap，纯静态输出。首页 3D 与动画为原生 CSS 3D + requestAnimationFrame 统一时间轴，星雾用 canvas 2D，不依赖 WebGL。
