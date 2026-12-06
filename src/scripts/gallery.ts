// 文章星野：交互增强层。
// 星野 HTML 由 Astro 服务端渲染（每颗文章星本身就是真实 <a> 链接，位置 / 大小 /
// 闪烁相位在构建期算死），本脚本只做「选中星切换 + 轻微视差 + 键盘 / 滚轮 / 控制条」。
// 脚本不运行，星野依然完整可见、可点、会闪；无 JS 时控制条默认隐藏。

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

	const f: Field = { root, field, nodes, selected: 0 };
	root.classList.add('gallery-ready');

	// 控制条：前一颗 / 后一颗 / 回到第一颗
	root.querySelectorAll<HTMLButtonElement>('.wheel-controls button').forEach((btn) => {
		btn.addEventListener('click', () => {
			const dir = btn.dataset.dir;
			if (dir === 'prev') step(f, -1);
			else if (dir === 'next') step(f, 1);
			else if (dir === 'reset') select(f, 0);
		});
	});

	// 节点是真实链接：点未选中的先「选中」并阻止跳转；点已选中的放行
	// （放行后由 page-transition 的全局委托接管「启封 · 展卷」转场；它检查 defaultPrevented）
	nodes.forEach((s, i) => {
		s.el.addEventListener('click', (e) => {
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
