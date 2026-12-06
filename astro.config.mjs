// @ts-check

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

// https://astro.build/config
// 站点域名，用于生成 canonical、sitemap 和 RSS 的绝对链接
// 当前为 WorkBuddy 分享链接域名；若以后迁移到 GitHub Pages / 自有域名，改这里并重新 build + 部署
export default defineConfig({
	site: 'https://my-blog-52570.app.workbuddy.host',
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
