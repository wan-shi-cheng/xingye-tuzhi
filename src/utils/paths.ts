/**
 * 站点路径工具。
 *
 * 部署在 GitHub Pages 项目站点时，站点位于 https://<user>.github.io/<repo>/，
 * 所有内部绝对路径都要带 `base` 前缀，否则资源与链接会 404。
 * Astro 的 `base` 不会自动改写 `<a href="/x">` 这类硬编码路径，因此统一走这里。
 *
 * 迁移到根域名（自定义域名 / <user>.github.io 仓库）时，把 astro.config.mjs 的
 * base 去掉，这里会自动退化为空串，无需改其他代码。
 */

const raw = import.meta.env.BASE_URL || '/';

/** 不带尾斜杠的 base，例如 '/xingye-tuzhi'；根路径时为 '' */
export const BASE = raw.endsWith('/') ? raw.slice(0, -1) : raw;

/** 给站点内绝对路径加上 base 前缀：url('/blog/') → '/xingye-tuzhi/blog/' */
export function url(path: string): string {
	return `${BASE}${path.startsWith('/') ? path : `/${path}`}`;
}
