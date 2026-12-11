// 书本状态机：目录态 / 星盘态是同一个 HTML 页的两个视觉状态，不销毁 DOM。
// 状态写进 URL（#toc-view / #stars-view）：浏览器后退、刷新停留、链接直达都生效。
// 有 JS：body[data-book-view] 控制显隐；无 JS：<a href="#..."> 配合 CSS :target 生效。
//
// 本期实现（Must）：开场 / 正向翻页 / 逆向返回 的动画全部交给 book-timeline.ts 的
// 统一时间轴（共享 t0 的阶段表）；星雾 burst / recall 由时间轴在正确时刻触发，
// 不再由这里零散 setTimeout 驱动。状态机本身（两态 / 历史 / Esc / 焦点）保持不变。
import { initStarMist } from './star-mist';
import { createBookTimeline, type BookTimeline } from './book-timeline';
import { getBookScene } from './book-scene';
import { PHONE_MQ } from '../utils/viewport';

// window.__starMist 的类型由 star-mist.ts 导出的 MistAPI 经 `declare global` 统一提供，
// 此处不再重复声明 —— 同名属性若给出两种不同类型会触发 TS2717（esbuild 不做类型检查才没暴露）。

type View = 'toc' | 'stars';
type Mode = 'flip' | 'return' | 'none' | 'pop';

const HASH = { toc: '#toc-view', stars: '#stars-view' };
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let timeline: BookTimeline | null = null;
let view: View = 'toc';
let opened = false;      // 开场封面是否已摊平落定
let flipping = false;    // 翻页 / 返回动画进行中（由时间轴完成回调复位）
let hasPushed = false;   // 本次会话是否压入过 stars 历史记录
let lastTocFocus: HTMLElement | null = null;

const root = () => document.body;
// 与 CSS 的 `@media (max-width: 680px)` 对齐（断点见 utils/viewport）：窄屏不加载 3D、不播开场
const PHONE = window.matchMedia(PHONE_MQ);

function stateFromHash(): View {
	return location.hash === HASH.stars ? 'stars' : 'toc';
}
function firstStar(): HTMLElement | null {
	return document.querySelector<HTMLElement>('.star-node');
}

// 正向翻页：交给统一时间轴；星雾由时间轴 hook 在页片离缝时触发
function startFlipAnimation(): void {
	flipping = true;
	timeline?.playFlip(() => { flipping = false; });
}
// 逆向返回：交给统一时间轴；星雾回流同刻触发
function startReturnAnimation(): void {
	flipping = true;
	timeline?.playReturn(() => { flipping = false; });
}

function applyView(next: View, mode: Mode): void {
	view = next;
	root().dataset.bookView = next;

	if (next === 'stars') {
		if (mode === 'flip') {
			startFlipAnimation(); // 内含星雾 burst 的触发时机
		} else {
			// 刷新 / 直达 / 浏览器前进：直接静态落定，不重放 2s 翻页
			window.__starMist?.showStatic();
		}
		// 同一个 3D 场景：相机从书桌推入星空，星野在深处浮起
		getBookScene().then((s) => s?.setView('stars', mode === 'none'));
		// 焦点移到第一颗星
		window.setTimeout(() => { try { firstStar()?.focus({ preventScroll: true }); } catch { /* noop */ } }, 60);
	} else {
		getBookScene().then((s) => s?.setView('toc', mode === 'none'));
		if (mode === 'return' || mode === 'pop') {
			startReturnAnimation(); // 内含星雾 recall 的触发时机
		} else {
			window.__starMist?.deactivate();
		}
		if (lastTocFocus && document.contains(lastTocFocus)) {
			try { lastTocFocus.focus({ preventScroll: true }); } catch { /* noop */ }
		}
	}
}

// 跳到星盘：压入一条历史记录，正向翻页
function flip(): void {
	if (flipping || view === 'stars') return;
	const active = document.activeElement as HTMLElement | null;
	if (active && active.closest('.book-toc')) lastTocFocus = active;
	hasPushed = true;
	try { history.pushState({ book: 'stars' }, '', HASH.stars); } catch { /* noop */ }
	applyView('stars', 'flip');
}

// 返回目录：优先用浏览器后退让 popstate 统一处理；直达星盘（无前置历史）时本地回退
function back(): void {
	if (flipping || view === 'toc') return;
	if (hasPushed) {
		hasPushed = false;
		try { history.back(); return; } catch { /* 落到下面 */ }
	}
	try { history.replaceState({ book: 'toc' }, '', HASH.toc); } catch { /* noop */ }
	applyView('toc', 'return');
}

// 开场：时间轴播完后标记落定；跳过 / 减少动效由时间轴 settle 立即放行
function finishIntro(): void {
	if (opened) return;
	opened = true;
	document.documentElement.classList.add('boot-done');
}
// 开场可能被推迟到 3D 场景就绪之后（最多 900ms），这段时间里的跳过要自己落定终态，
// 否则点击没反应、晚到的 playIntro 还会把封面再翻一遍。
let introStarted = false;
function playIntro(): void {
	if (introStarted) return;
	introStarted = true;
	timeline?.playIntro(finishIntro);
}
function skipIntro(): void {
	if (introStarted) { timeline?.skipIntro(); return; }
	introStarted = true;
	document.getElementById('bkcv-stage')?.classList.add('is-landed', 'is-unsealed');
	getBookScene().then((sc) => sc?.setCover(-176, true));
	finishIntro();
}

// 封面待机可交互（Should）：只保留「高光跟手」，书体本身静止。
// 曾经用两个指针变量驱动整本书做 3D 视差（轻微俯仰 + 左右转），
// 但监听挂在 document 上时，封面翻开之后只要鼠标移动整本书就会明显滑动 / 晃动，
// 与「同一本书稳定摊开」的观感冲突 —— 故改为只移动极淡的径向高光位置，
// 不写任何 transform，书壳从落定到终态始终一动不动。
// 监听挂 document：书壳层 pointer-events:none（不拦截纸页点击），且开场暗场层
// z 210 会截获指针，挂在书壳上收不到事件。减少动效偏好下整段跳过。
function initCoverParallax(): void {
	if (reduced()) return;
	const stage = document.getElementById('bkcv-stage');
	const gloss = document.getElementById('bkcv-gloss');
	if (!stage) return;
	document.addEventListener('pointermove', (e) => {
		const r = stage.getBoundingClientRect();
		const x = (e.clientX - r.left) / r.width - 0.5;
		const y = (e.clientY - r.top) / r.height - 0.5;
		if (gloss) {
			gloss.style.setProperty('--bkcv-gx', ((x + 0.5) * 100).toFixed(1) + '%');
			gloss.style.setProperty('--bkcv-gy', ((y + 0.5) * 100).toFixed(1) + '%');
			// 书壳层 pointer-events:none，CSS :hover 收不到；反光改由指针直接点亮
			gloss.style.opacity = '1';
		}
	}, { passive: true });
	document.addEventListener('pointerleave', () => {
		if (gloss) {
			gloss.style.setProperty('--bkcv-gx', '30%');
			gloss.style.setProperty('--bkcv-gy', '24%');
			gloss.style.opacity = '0';
		}
	}, { passive: true });
}

function init(): void {
	initStarMist();

	timeline = createBookTimeline({
		onMistBurst: () => window.__starMist?.burst(),
		onMistRecall: () => window.__starMist?.recall(),
	});

	const startStars = stateFromHash() === 'stars' || (history.state && (history.state as any).book === 'stars');
	view = startStars ? 'stars' : 'toc';
	root().dataset.bookView = view;
	opened = startStars || reduced();

	if (startStars) {
		// 直达 / 刷新停留在星盘：跳过开场封面，星野静态落定。
		// 同时把封面书壳直接推到终态（落定 + 已启封），让它作为封皮底衬常驻，
		// 避免 CSS 初始态（rig opacity:0 / 暗场未退）在这一路径残留。
		document.documentElement.classList.add('boot-done');
		document.getElementById('bkcv-stage')?.classList.add('is-landed', 'is-unsealed');
		try { history.replaceState({ book: 'stars' }, '', HASH.stars); } catch { /* noop */ }
		window.__starMist?.showStatic();
		// 直达路径不走 applyView，这里单独把相机推到星空、封面退场
		getBookScene().then((sc) => sc?.setView('stars', true));
	} else if (PHONE.matches) {
		// 手机没有书本开场：窄屏是「序言卡 + 目录卡」，封面与翻页页片都不参与。
		// 直接落终态，省掉 3D 分包与 2.9s 开场。
		document.documentElement.classList.add('boot-done');
		opened = true;
		window.__starMist?.deactivate();
	} else {
		window.__starMist?.deactivate();
		// 开场由 3D 封面承担：先等场景就绪再起时间轴（最多等 900ms）。
		// 否则封面翻到一半才换成 3D，交接处会跳一下；等不到就按 CSS 兜底继续。
		const ready = getBookScene();
		const cap = new Promise<void>((r) => window.setTimeout(r, 900));
		Promise.race([ready, cap]).then(() => playIntro());
	}

	// 控件：翻页 / 返回
	const turn = document.getElementById('turn-page');
	const backBtn = document.getElementById('back-to-toc');
	if (turn) turn.addEventListener('click', (e) => { e.preventDefault(); flip(); });
	// 窄屏入口在目录末尾（占整行，不压字），与桌面悬浮按钮同一行为
	document.querySelectorAll<HTMLAnchorElement>('[data-flip]').forEach((el) => {
		if (el.id === 'turn-page') return;
		el.addEventListener('click', (e) => { e.preventDefault(); flip(); });
	});
	if (backBtn) backBtn.addEventListener('click', (e) => { e.preventDefault(); back(); });

	initCoverParallax();

	// 跳过开场：开场层已无按钮，保留「任意点击开场层」与下方 Esc 两条无按钮路径
	const coverLayer = document.querySelector('.bk-intro');
	if (coverLayer) coverLayer.addEventListener('click', skipIntro);

	// Esc 阶段化：开场阶段＝跳过；书页星盘态＝返回目录。单一监听，不重复挂 { once: true }
	document.addEventListener('keydown', (e) => {
		if (e.key !== 'Escape') return;
		if (!opened) { skipIntro(); return; }
		if (view === 'stars') { e.preventDefault(); back(); }
	});

	// 浏览器前进 / 后退
	window.addEventListener('popstate', () => {
		const target = stateFromHash();
		if (target === view) return;
		if (target === 'toc') { hasPushed = false; applyView('toc', 'return'); }
		else applyView('stars', 'none');
	});
	window.addEventListener('hashchange', () => {
		const target = stateFromHash();
		if (target !== view) applyView(target, target === 'toc' ? 'return' : 'none');
	});
}

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
	init();
}
