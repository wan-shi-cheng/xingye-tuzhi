// 沉浸式互动首页。核心内容不依赖 JS，脚本只做增强。
// 每个模块独立隔离：单个模块失败不影响其余功能。
import anime from 'animejs/lib/anime.es.js';

type Post = { id: string; title: string; description: string; date: string; url: string };

const K = { theme: 'wb-theme', name: 'wb-visitor-name', visits: 'wb-visits' };

function safeGet(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function safeSet(key: string, val: string): void { try { localStorage.setItem(key, val); } catch { /* 隐私模式静默失败 */ } }
function el<T extends HTMLElement = HTMLElement>(id: string): T | null { return document.getElementById(id) as T | null; }
function reducedMotion(): boolean { return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false; }

// ---------- 站点数据（从页面 JSON 读取）----------
function readPosts(): Post[] {
	try {
		const node = el('site-data');
		if (!node) return [];
		const data = JSON.parse(node.textContent || '{}');
		return Array.isArray(data.posts) ? data.posts : [];
	} catch { return []; }
}

// ---------- 主题切换 ----------
function initTheme(): (theme?: string) => string {
	// 明亮为默认：仅显式 dark 走降饱和深钢蓝变体
	let current = 'light';
	try {
		const saved = safeGet(K.theme);
		current = saved === 'dark' ? 'dark' : 'light';
		document.documentElement.dataset.theme = current;
	} catch { /* noop */ }
	const btn = el('theme-toggle');
	const syncLabel = () => btn?.setAttribute('aria-label', current === 'light' ? '切换到深色模式' : '切换到浅色模式');
	function apply(next?: string) {
		current = next === 'light' ? 'light' : next === 'dark' ? 'dark' : current === 'dark' ? 'light' : 'dark';
		document.documentElement.dataset.theme = current;
		safeSet(K.theme, current);
		syncLabel();
	}
	// 按钮点击由 Footer 中的全局脚本统一处理（顶栏移除后主题开关落在共享页脚），
	// 这里不再绑定 click，否则双重绑定会让一次点击被切换两次而互相抵消。
	syncLabel();
	return (theme?: string) => {
		if (theme) apply(theme);
		// 返回文档真实主题，避免按钮切换后闭包内的 current 与页面状态不一致
		return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
	};
}

// ---------- 打字机标语 ----------
function initTypewriter(): void {
	const node = el('typing-text');
	if (!node) return;
	const phrases = ['把想法写成代码的人', 'AI Agent 的折腾爱好者', '相信文字的力量', '把闪过的念头存进星图'];
	if (reducedMotion()) { node.textContent = phrases[0]; return; }
	let pi = 0, ci = 0, deleting = false;
	function tick() {
		const full = phrases[pi];
		node!.textContent = full.slice(0, ci);
		if (!deleting) {
			ci++;
			if (ci > full.length) { deleting = true; ci = full.length; setTimeout(tick, 1700); return; }
			setTimeout(tick, 85);
		} else {
			ci--;
			if (ci === 0) { deleting = false; pi = (pi + 1) % phrases.length; }
			setTimeout(tick, 40);
		}
	}
	setTimeout(tick, 500);
}

// ---------- 滚动揭示 ----------
function initReveal(): void {
	document.body.classList.add('js-ready');
	const items = Array.from(document.querySelectorAll<HTMLElement>('.reveal'));
	if (reducedMotion() || !('IntersectionObserver' in window)) {
		items.forEach((n) => n.classList.add('revealed'));
		return;
	}
	const io = new IntersectionObserver((entries) => {
		entries.forEach((entry) => {
			if (entry.isIntersecting) {
				// 快速滚动时跳过渐进延迟，避免访客等动画
				if (document.body.classList.contains('fast-scroll')) {
					(entry.target as HTMLElement).style.transitionDelay = '0ms';
				}
				(entry.target as HTMLElement).classList.add('revealed');
				io.unobserve(entry.target);
			}
		});
	}, { threshold: 0.1, rootMargin: '0px 0px -30px 0px' });
	items.forEach((n, i) => { n.style.transitionDelay = `${(i % 4) * 70}ms`; io.observe(n); });
}

// ---------- 滚动节奏：快滚时缩短过渡，慢滚时保留叙事细节 ----------
function initScrollPacing(): void {
	let lastY = window.scrollY;
	let lastT = performance.now();
	let timer = 0;
	window.addEventListener('scroll', () => {
		const y = window.scrollY;
		const t = performance.now();
		const velocity = Math.abs(y - lastY) / Math.max(16, t - lastT); // px/ms
		lastY = y; lastT = t;
		if (velocity > 1.4) {
			document.body.classList.add('fast-scroll');
			window.clearTimeout(timer);
			timer = window.setTimeout(() => document.body.classList.remove('fast-scroll'), 220);
		}
	}, { passive: true });
}

// ---------- 章节叙事：当前章节高亮，细节随章节显现 ----------
function initChapters(): void {
	const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-chapter]'));
	const links = Array.from(document.querySelectorAll<HTMLElement>('[data-chapter-link]'));
	if (!sections.length) return;
	const activate = (id: string) => {
		sections.forEach((s) => s.classList.toggle('chapter-active', s.id === id));
		links.forEach((a) => a.classList.toggle('active', a.dataset.chapterLink === id));
	};
	activate(sections[0].id);
	if (!('IntersectionObserver' in window)) return;
	const io = new IntersectionObserver((entries) => {
		const visible = entries
			.filter((e) => e.isIntersecting)
			.sort((a, b) => b.intersectionRatio - a.intersectionRatio);
		if (visible.length) activate((visible[0].target as HTMLElement).id);
	}, { rootMargin: '-35% 0px -45% 0px', threshold: [0, 0.1, 0.4] });
	sections.forEach((s) => io.observe(s));
}

// ---------- 滚动进度 ----------
function initScrollProgress(): void {
	const bar = el('scroll-progress');
	if (!bar) return;
	let raf = 0;
	function update() {
		raf = 0;
		const h = document.documentElement.scrollHeight - window.innerHeight;
		bar!.style.width = `${h > 0 ? Math.min(100, Math.max(0, (window.scrollY / h) * 100)) : 0}%`;
	}
	window.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(update); }, { passive: true });
	update();
}

// ---------- 鼠标光晕 ----------
function initCursorGlow(): void {
	if (reducedMotion() || window.matchMedia?.('(hover: none)').matches) return;
	const glow = el('cursor-glow');
	if (!glow) return;
	let x = -300, y = -300, tx = -300, ty = -300, raf = 0;
	function loop() {
		x += (tx - x) * 0.14; y += (ty - y) * 0.14;
		glow!.style.transform = `translate3d(${x}px, ${y}px, 0)`;
		raf = (Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5) ? requestAnimationFrame(loop) : 0;
	}
	window.addEventListener('mousemove', (e) => { tx = e.clientX; ty = e.clientY; if (!raf) raf = requestAnimationFrame(loop); }, { passive: true });
}

// ---------- 粒子背景（canvas 2D，完全不依赖 WebGL）----------
// 颜色读 CSS 变量 --signal，随主题切换重取；避免浅色主题下 hardcoded 浅蓝粒子不可见。
function readSignalRGB(): [number, number, number] {
	try {
		const raw = getComputedStyle(document.documentElement).getPropertyValue('--signal').trim();
		if (raw.startsWith('#')) {
			let hex = raw.slice(1);
			if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
			const num = parseInt(hex, 16);
			if (!isNaN(num)) return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
		}
		const m = raw.match(/(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
		if (m) return [+m[1], +m[2], +m[3]];
	} catch { /* noop */ }
	return [74, 128, 184];
}
function initParticles(): void {
	if (reducedMotion()) return;
	const canvas = el<HTMLCanvasElement>('particles');
	if (!canvas) return;
	const ctx = canvas.getContext('2d');
	if (!ctx) return;
	let w = 0, h = 0, dpr = 1, points: { x: number; y: number; vx: number; vy: number; r: number }[] = [];
	let sig = readSignalRGB();
	const refreshSignal = () => { sig = readSignalRGB(); };
	document.addEventListener('wb:theme-change', refreshSignal);
	try { new MutationObserver(refreshSignal).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); } catch { /* noop */ }
	function resize() {
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		w = window.innerWidth; h = Math.max(window.innerHeight, 700);
		canvas!.width = w * dpr; canvas!.height = h * dpr;
		canvas!.style.width = w + 'px'; canvas!.style.height = h + 'px';
		ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
		const count = w < 768 ? 26 : 48;
		points = Array.from({ length: count }, () => ({
			x: Math.random() * w, y: Math.random() * h,
			vx: (Math.random() - 0.5) * 0.32, vy: (Math.random() - 0.5) * 0.32,
			r: Math.random() * 1.6 + 0.6,
		}));
	}
	function frame() {
		ctx!.clearRect(0, 0, w, h);
		for (const p of points) {
			p.x += p.vx; p.y += p.vy;
			if (p.x < 0 || p.x > w) p.vx *= -1;
			if (p.y < 0 || p.y > h) p.vy *= -1;
			ctx!.beginPath();
			ctx!.arc(p.x, p.y, p.r, 0, Math.PI * 2);
			ctx!.fillStyle = `rgba(${sig[0]},${sig[1]},${sig[2]},0.5)`;
			ctx!.fill();
		}
		for (let i = 0; i < points.length; i++) {
			for (let j = i + 1; j < points.length; j++) {
				const a = points[i], b = points[j];
				const dx = a.x - b.x, dy = a.y - b.y;
				const dist2 = dx * dx + dy * dy;
				if (dist2 < 15000) {
					ctx!.beginPath();
					ctx!.moveTo(a.x, a.y); ctx!.lineTo(b.x, b.y);
					ctx!.strokeStyle = `rgba(${sig[0]},${sig[1]},${sig[2]},${0.16 * (1 - dist2 / 15000)})`;
					ctx!.lineWidth = 1;
					ctx!.stroke();
				}
			}
		}
		requestAnimationFrame(frame);
	}
	resize();
	window.addEventListener('resize', resize, { passive: true });
	frame();
}

// ---------- 主题按钮入场脉冲 ----------
function initThemePulse(): void {
	if (reducedMotion()) return;
	try {
		const btn = el('theme-toggle');
		if (!btn) return;
		setTimeout(() => anime({ targets: btn, scale: [1, 1.12, 1], duration: 900, easing: 'easeInOutSine' }), 1400);
	} catch { /* noop */ }
}

// ============ 终端命令系统 ============
function initTerminal(posts: Post[], setTheme: (t?: string) => string): void {
	const body = el('term-output');
	const form = el<HTMLFormElement>('term-form');
	const input = el<HTMLInputElement>('term-input');
	const promptName = el('term-name');
	if (!body || !form || !input) return;

	const visitorName = safeGet(K.name);
	if (promptName) promptName.textContent = visitorName ? `${visitorName}@blog` : 'guest@blog';

	let rawVisits = parseInt(safeGet(K.visits) || '0', 10);
	const visits = isNaN(rawVisits) ? 0 : rawVisits;
	const saved = safeGet(K.visits);
	safeSet(K.visits, String(visits + 1));
	const isFirst = saved === null;

	const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

	function append(text: string, cls = 'term-line', raw = false) {
		const div = document.createElement('div');
		div.className = cls;
		if (raw) div.innerHTML = text; else div.textContent = text;
		body!.appendChild(div);
		body!.scrollTop = body!.scrollHeight;
		return div;
	}
	function appendTyped(text: string, cls = 'term-line') {
		if (reducedMotion() || text.length > 160) { append(text, cls); return; }
		const div = append('', cls);
		let ci = 0;
		const step = () => {
			ci++;
			div!.textContent = text.slice(0, ci);
			body!.scrollTop = body!.scrollHeight;
			if (ci < text.length) setTimeout(step, 18);
		};
		setTimeout(step, 20);
	}
	const hour = new Date().getHours();
	const period = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';

	const welcomeLines: string[] = isFirst
		? [`${period}！第一次来这里，欢迎你 👋`, '我是这个博客的主人。这里没有花哨的套路，只有真实的代码与想法。', '敲 help 看看能玩什么——或者，用 name 你的名字 让我记住你。']
		: [`${period}，${visitorName || '朋友'}！这是你第 ${visits + 1} 次来访 👋`, '又见面了。敲 help 查看命令，或直接输入 ls 看看最近写了什么。'];

	const history: string[] = [];
	let histIdx = 0;

	function greetingFromName(name: string): string[] {
		return [`好的，${name}！记住你了 ✨`, '下次再来，我会认出你的。这条记忆只存在你自己的浏览器里，不会上传到任何地方。'];
	}

	function runCommand(raw: string) {
		const cmd = raw.trim();
		if (!cmd) return;
		append(`${visitorName ? visitorName + '@blog' : 'guest@blog'} ~ $ ${cmd}`, 'term-echo');
		history.push(cmd); histIdx = history.length;
		const [head, ...rest] = cmd.split(/\s+/);
		const arg = rest.join(' ');
		const lower = head.toLowerCase();

		switch (lower) {
			case 'help':
				append([
					'可用命令：',
					'  help              显示这份帮助',
					'  ls / articles     列出所有文章',
					'  cat <序号>         打开某篇文章（如 cat 1）',
					'  name <你的名字>    让我记住你',
					'  whoami            关于博主',
					'  theme [dark|light] 切换主题',
					'  contact           怎么找到我',
					'  date              今天的问候',
					'  quote             随机一句话',
					'  sudo              试试看？',
					'  clear             清空屏幕',
				].join('\n'), 'term-block');
				break;
			case 'ls':
			case 'articles':
			case 'list': {
				if (!posts.length) { append('文章列表暂时读不到，稍后再试。', 'term-line'); break; }
				append(`共 ${posts.length} 篇文章：`, 'term-line');
				let idx = 1;
				for (const p of posts) {
					const line = document.createElement('div');
					line.className = 'term-line term-post';
					line.innerHTML = `<span class="term-idx">[${idx}]</span> <a href="${esc(p.url)}">${esc(p.title)}</a> <span class="term-date">${esc(p.date)}</span>`;
					body!.appendChild(line);
					idx++;
				}
				body!.scrollTop = body!.scrollHeight;
				append('提示：输入 cat 序号 可以直接打开文章。', 'term-dim');
				break;
			}
			case 'cat':
			case 'open': {
				const n = parseInt(arg, 10);
				if (!isNaN(n) && n >= 1 && n <= posts.length) {
					const p = posts[n - 1];
					append(`正在打开：${p.title} →`, 'term-line');
					setTimeout(() => { window.location.href = p.url; }, 550);
				} else if (arg) {
					const found = posts.find((p) => p.title.includes(arg) || p.id.includes(arg.toLowerCase()));
					if (found) { append(`找到：${found.title}，正在打开 →`, 'term-line'); setTimeout(() => { window.location.href = found.url; }, 550); }
					else append(`没找到匹配「${arg}」的文章，试试 ls 看看列表。`, 'term-line');
				} else append('用法：cat 1  （序号见 ls）', 'term-dim');
				break;
			}
			case 'name': {
				if (!arg) { append('用法：name 你的名字', 'term-dim'); break; }
				const clean = arg.slice(0, 24);
				safeSet(K.name, clean);
				if (promptName) promptName.textContent = `${clean}@blog`;
				greetingFromName(clean).forEach((l) => appendTyped(l, 'term-accent'));
				break;
			}
			case 'whoami':
			case 'about':
				append(['一个热爱折腾 AI Agent 的创造者。', '写代码、写文章、写想法。相信文字的力量，也相信 AI 会重新定义创作。', '想了解更多，点上面的「关于我」。'].join('\n'), 'term-block');
				break;
			case 'theme':
				if (arg === 'dark' || arg === 'light') { setTheme(arg); append(`主题已切换为 ${arg === 'dark' ? '深色' : '浅色'}。`, 'term-line'); }
				else append(`当前主题：${setTheme() === 'dark' ? '深色' : '浅色'}。用法：theme light / theme dark`, 'term-dim');
				break;
			case 'contact':
				append(['想聊聊？', '  文章评论区 · 页面底部的社交链接 · 或直接发邮件给我', '（在 src/consts.ts 里把社交链接改成你自己的）'].join('\n'), 'term-block');
				break;
			case 'date':
				append(`${period}！今天是 ${new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}。`, 'term-line');
				break;
			case 'quote': {
				const quotes = ['保持好奇，保持愚蠢。', '写下来，才算真正想清楚。', '最好的工具，是你真正用起来的那个。', '与其焦虑 AI 会取代你，不如先用它把想法做出来。', '持续输出，是最好的学习方法。'];
				append('「' + quotes[Math.floor(Math.random() * quotes.length)] + '」', 'term-accent');
				break;
			}
			case 'sudo':
				append(['权限不足。', '不过这份坚持，我收下了 😄'].join('\n'), 'term-block');
				break;
			case 'banner':
				append(['  ╭──────────────────────╮', '  │   欢迎来到星野图志   │', '  ╰──────────────────────╯'].join('\n'), 'term-block');
				break;
			case 'echo':
				append(arg || '', 'term-line');
				break;
			case 'clear':
				body!.innerHTML = '';
				break;
			default:
				append(`未找到命令：${head}。输入 help 查看可用命令。`, 'term-error');
		}
	}

	form.addEventListener('submit', (e) => { e.preventDefault(); const v = input.value; input.value = ''; runCommand(v); });
	input.addEventListener('keydown', (e) => {
		if (e.key === 'ArrowUp') { e.preventDefault(); if (histIdx > 0) { histIdx--; input.value = history[histIdx] || ''; } }
		else if (e.key === 'ArrowDown') { e.preventDefault(); if (histIdx < history.length - 1) { histIdx++; input.value = history[histIdx] || ''; } else { histIdx = history.length; input.value = ''; } }
	});
	// 快捷命令按钮
	document.querySelectorAll<HTMLElement>('[data-cmd]').forEach((btn) => {
		btn.addEventListener('click', () => { runCommand(btn.dataset.cmd || ''); input.focus(); });
	});

	welcomeLines.forEach((l, i) => setTimeout(() => appendTyped(l, i === 0 ? 'term-accent' : 'term-line'), 300 + i * 420));
	// 暴露给验证脚本及后续增强使用
	(window as any).__term = { runCommand, posts, visitorName, visits };
}

// ============ 启动（各模块独立隔离）============
function boot(id: string, fn: () => unknown): unknown {
	try { return fn(); } catch (e) { console.warn(`[interactive] ${id} 初始化失败`, e); return undefined; }
}

boot('theme', () => {
	const setTheme = initTheme();
	boot('typewriter', initTypewriter);
	boot('reveal', initReveal);
	boot('scroll', initScrollProgress);
	boot('scroll-pacing', initScrollPacing);
	boot('chapters', initChapters);
	boot('glow', initCursorGlow);
	boot('particles', initParticles);
	boot('theme-pulse', initThemePulse);
	boot('terminal', () => initTerminal(readPosts(), setTheme));
	return setTheme;
});
