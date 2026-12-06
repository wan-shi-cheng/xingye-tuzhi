// @ts-check

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

// 站点域名与子路径，用于生成 canonical、sitemap、RSS 和分享卡的绝对链接。
//
// 当前部署：GitHub Pages 项目站点 → https://wan-shi-cheng.github.io/xingye-tuzhi/
// base 是仓库名，站点因此挂在子路径下。内部链接统一经 src/utils/paths.ts 的 url() 加前缀。
//
// 若迁到自定义域名或 <user>.github.io 仓库（根路径），把 base 删掉即可，
// 其余代码无需改动。
const SITE = 'https://wan-shi-cheng.github.io';
const BASE = '/xingye-tuzhi';

export default defineConfig({
	site: SITE,
	base: BASE,
	integrations: [mdx(), sitemap()],
	// 代码块跟随站点主题：浅色用 github-light（亮底不吃纸张），
	// 深色仍用 github-dark。背景色由 CSS 统一覆盖为纸面令牌。
	markdown: {
		shikiConfig: {
			themes: { light: 'github-light', dark: 'github-dark' },
			wrap: false,
		},
	},
});
