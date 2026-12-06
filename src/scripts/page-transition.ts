// 文章转场：站内文章链接 →「启封 · 展卷」载入层 → 跳转 → 目标文章页入场动画。
// 书内展示层统一典籍语汇（Q14）：转场覆盖层用翻页/启封意象，不用仪器 / 信号 / 坐标语汇；
// 书外页 /terminal 与 404 的「SIGNAL LOST」属有意为之的观测台层次对照，保持不变。
// 无 JS 时链接原生跳转；prefers-reduced-motion 时直接跳转，不播放动画。

const FLAG = 'wb-page-transition';
const DURATION = 420;

declare global {
	interface Window {
		__wbNavigate?: (href: string) => void;
	}
}

function reduced(): boolean {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isArticleHref(href: string): boolean {
	// 只拦截文章详情 /blog/<slug>/，不拦截列表页 /blog/ 与外链
	if (!href || href.startsWith('#')) return false;
	let path = href;
	try {
		const u = new URL(href, window.location.href);
		if (u.origin !== window.location.origin) return false;
		path = u.pathname;
	} catch {
		return false;
	}
	return /^\/blog\/[^/]+\/?$/.test(path);
}

function buildVeil(): HTMLElement | null {
	if (document.querySelector('.page-veil')) return null;
	const veil = document.createElement('div');
	veil.className = 'page-veil';
	veil.setAttribute('aria-hidden', 'true');

	const disc = document.createElement('div');
	disc.className = 'veil-disc';
	const dot = document.createElement('span');
	dot.className = 'veil-disc-dot';
	disc.append(dot);

	const label = document.createElement('div');
	label.className = 'veil-label';
	label.textContent = '启封 · 展卷';

	const track = document.createElement('div');
	track.className = 'veil-track';
	const fill = document.createElement('span');
	track.append(fill);

	const sub = document.createElement('div');
	sub.className = 'veil-sub';
	sub.textContent = '正在翻至此页 …';

	veil.append(disc, label, track, sub);
	document.body.appendChild(veil);
	// 强制回流，确保进入过渡生效
	void veil.offsetWidth;
	veil.classList.add('is-active');
	return veil;
}

function navigate(href: string): void {
	if (reduced()) {
		window.location.href = href;
		return;
	}
	try { sessionStorage.setItem(FLAG, '1'); } catch { /* 隐私模式忽略 */ }
	buildVeil();
	window.setTimeout(() => { window.location.href = href; }, DURATION);
}

function init(): void {
	// 目标页入场：class 已由 BaseHead 的行内脚本在渲染前加上，这里只负责收尾移除
	if (document.documentElement.classList.contains('page-entering')) {
		window.setTimeout(() => document.documentElement.classList.remove('page-entering'), 700);
	}

	window.__wbNavigate = navigate;

	document.addEventListener('click', (e) => {
		if (e.defaultPrevented || e.button !== 0) return;
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		const target = e.target as HTMLElement | null;
		const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
		if (!anchor) return;
		if (anchor.target && anchor.target !== '_self') return;
		if (anchor.hasAttribute('download')) return;
		const href = anchor.getAttribute('href') || '';
		if (!isArticleHref(href)) return;
		e.preventDefault();
		navigate(href);
	});
}

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
	init();
}
