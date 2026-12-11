// 文章星野：交互增强层。
// 星野 HTML 由 Astro 服务端渲染（每颗文章星本身就是真实 <a> 链接，位置 / 大小 /
// 闪烁相位在构建期算死），本脚本只做「选中星切换 + 星云转动 + 轻微视差 + 键盘 / 滚轮」。
// 脚本不运行，星野依然完整可见、可点、会闪，只是不转动、不产生视差。

type StarNode = {
	el: HTMLAnchorElement;
	depth: number;
	visual: number;
};

type Field = {
	root: HTMLElement;
	field: HTMLElement;
	nodes: StarNode[];
	selected: number;
	// 星云转动的单步角度：总幅度固定，按篇数分摊，篇数多时每步自动变小
	spinStep: number;
	reduce: boolean;
};

function select(f: Field, index: number): void {
	const n = f.nodes.length;
	if (!n) return;
	const next = ((index % n) + n) % n;
	f.selected = next;
	f.nodes.forEach((s, i) => {
		const on = i === next;
		s.el.classList.toggle('is-selected', on);
		s.el.setAttribute('aria-current', on ? 'true' : 'false');
	});
	// 星云与暗星层各自读取 --spin（CSS 里一正一反），切换星时整体缓转
	// 减少动效偏好下不转：位置一变会让人找不着刚选中的那颗
	if (!f.reduce) f.field.style.setProperty('--spin', `${(next * f.spinStep).toFixed(2)}deg`);
}

function step(f: Field, dir: number): void {
	select(f, f.selected + dir);
}

// 视差：鼠标 / 拖动在星野内移动时，近处的星位移更多，营造立体感（±12px）。
function parallax(f: Field, clientX: number, clientY: number): void {
	const r = f.field.getBoundingClientRect();
	const nx = (clientX - (r.left + r.width / 2)) / (r.width / 2);
	const ny = (clientY - (r.top + r.height / 2)) / (r.height / 2);
	const cx = Math.max(-1, Math.min(1, nx));
	const cy = Math.max(-1, Math.min(1, ny));
	for (const s of f.nodes) {
		const k = 12 * s.visual;
		s.el.style.setProperty('--px', `${(-cx * k).toFixed(1)}px`);
		s.el.style.setProperty('--py', `${(-cy * k).toFixed(1)}px`);
	}
}
function resetParallax(f: Field): void {
	for (const s of f.nodes) {
		s.el.style.setProperty('--px', '0px');
		s.el.style.setProperty('--py', '0px');
	}
}

function initGallery(root: HTMLElement): void {
	const field = root.querySelector<HTMLElement>('.star-field');
	const nodeEls = Array.from(root.querySelectorAll<HTMLAnchorElement>('.star-node'));
	if (!field || !nodeEls.length) return;

	const nodes: StarNode[] = nodeEls.map((el) => ({
		el,
		depth: parseFloat(el.dataset.depth || '0.5'),
		visual: parseFloat(el.dataset.visual || '1'),
	}));

	const f: Field = {
		root,
		field,
		nodes,
		selected: 0,
		// 转完一轮总幅度 24°：足够看出「星野在转向」，又不至于把星云甩出画面
		spinStep: nodes.length > 1 ? 24 / (nodes.length - 1) : 0,
		reduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
	};

	// 节点是真实链接：点未选中的先「选中」并阻止跳转；点已选中的放行
	// （放行后由 page-transition 的全局委托接管「启封 · 展卷」转场；它检查 defaultPrevented）
	nodes.forEach((s, i) => {
		s.el.addEventListener('click', (e) => {
			if (swiped) { e.preventDefault(); return; } // 刚滑过一颗，不把手指落点当成点击
			if (i === f.selected) return; // 已选中 → 让链接自然跳转
			e.preventDefault();
			select(f, i);
		});
	});

	// 方向键：完整留给星野切换（返回目录只走按钮 / Esc / 浏览器后退）
	root.addEventListener('keydown', (e) => {
		if (e.key === 'ArrowRight') { e.preventDefault(); step(f, 1); }
		else if (e.key === 'ArrowLeft') { e.preventDefault(); step(f, -1); }
	});

	// 滚轮：节流后切换一颗
	let wheelAcc = 0;
	root.addEventListener('wheel', (e) => {
		if (!f.field.contains(e.target as Node)) return;
		e.preventDefault();
		wheelAcc += e.deltaY + e.deltaX;
		if (Math.abs(wheelAcc) > 24) {
			step(f, wheelAcc > 0 ? 1 : -1);
			wheelAcc = 0;
		}
	}, { passive: false });

	// 触屏：左右滑切换一颗。手机没有滚轮与方向键，这是唯一的「浏览下一颗」手势。
	// 滑动后紧跟的那次 click 要吞掉，否则会顺手把滑过的那颗选中。
	let tStartX = 0, tStartY = 0, tStartAt = 0, swiped = false;
	f.field.addEventListener('pointerdown', (e) => {
		if (e.pointerType === 'mouse') return;
		tStartX = e.clientX; tStartY = e.clientY; tStartAt = performance.now();
		swiped = false;
	}, { passive: true });
	f.field.addEventListener('pointerup', (e) => {
		if (e.pointerType === 'mouse') return;
		const dx = e.clientX - tStartX;
		const dy = e.clientY - tStartY;
		const fast = performance.now() - tStartAt < 900;
		if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.15 && fast) {
			swiped = true;
			step(f, dx < 0 ? 1 : -1);
			window.setTimeout(() => { swiped = false; }, 80);
		}
	}, { passive: true });

	// 拖动 / 鼠标移动 → 视差（不再整盘旋转、不再吸附）
	let dragging = false;
	f.field.addEventListener('pointerdown', (e) => {
		if ((e.target as HTMLElement).closest('.star-card')) return;
		dragging = true;
		f.field.classList.add('is-dragging');
	});
	const onMove = (e: PointerEvent) => { if (dragging || e.pointerType === 'mouse') parallax(f, e.clientX, e.clientY); };
	f.field.addEventListener('pointermove', onMove);
	const endDrag = () => { dragging = false; f.field.classList.remove('is-dragging'); };
	f.field.addEventListener('pointerup', endDrag);
	f.field.addEventListener('pointercancel', endDrag);
	f.field.addEventListener('pointerleave', () => { if (!dragging) resetParallax(f); });
	window.addEventListener('pointerup', endDrag);

	// 选中第一颗
	select(f, 0);
}

export function initGalleries(): void {
	document.querySelectorAll<HTMLElement>('[data-gallery]').forEach((root) => {
		try { initGallery(root); } catch (e) { console.warn('[gallery] 初始化失败', e); }
	});
}
