// 星雾：Canvas 2D 粒子系统（不引入 WebGL，避开历史上模型崩溃的路径）。
// 三层：远景星云由 CSS 静态绘制；中景雾粒 + 近景光尘由本脚本绘制。
// 两种角色：
//   spark —— 翻页时从书缝涌出，缓动收敛到各文章星的真实坐标（getBoundingClientRect），
//            到位后淡出、星标点亮；返回目录时复用同一批粒子反向插值回流书缝。
//   mist  —— 星盘态常驻的慢速雾粒，飘散在星野里。
// 颜色读深空令牌 --cosmos-teal，主题切换（wb:theme-change / data-theme 变更）时重取；
// 深空星野不随明暗主题变色，星雾与冷电离星云保持同源。
// 画布仅在星盘态激活；减少动效偏好直接跳过粒子，星野由 SSR 静态呈现。

import { PHONE_MAX } from '../utils/viewport';

type RGB = [number, number, number];

type Particle = {
	x: number; y: number;
	sx: number; sy: number;      // 起点（书缝 / recall 时的快照位置）
	tx: number; ty: number;      // 目标
	midX: number; midY: number;  // 上飘中途控制点
	cx: number; cy: number;      // 当前漂散中心（mist 用）
	vx: number; vy: number;      // 漂移速度
	r: number;
	a: number;
	role: 'spark' | 'mist';
	hist: { x: number; y: number }[];
	histMax: number;
	seed: number;
	arrived: boolean;
	targetIndex: number;         // spark 收敛到哪颗文章星（供过渡后重取坐标）
};

type Phase = 'idle' | 'burst' | 'ambient' | 'recall';

const DPR = () => Math.min(window.devicePixelRatio || 1, 2);
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function readSignal(): RGB {
	try {
		const raw = getComputedStyle(document.documentElement).getPropertyValue('--cosmos-teal').trim();
		if (raw.startsWith('#')) {
			let h = raw.slice(1);
			if (h.length === 3) h = h.split('').map((c) => c + c).join('');
			const num = parseInt(h, 16);
			if (!isNaN(num)) return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
		}
		const m = raw.match(/(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
		if (m) return [+m[1], +m[2], +m[3]];
	} catch { /* noop */ }
	return [111, 179, 184];
}
const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const WHITE: RGB = [226, 244, 245];
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// 对外最小契约：书本状态机 / 时间轴只依赖这四个方法，不依赖具体实现类。
// 导出供 `declare global` 引用 —— 全局声明里若用未导出的私有类名会触发 TS4081。
export interface MistAPI {
	burst(onDone?: () => void): void;
	recall(onDone?: () => void): void;
	showStatic(): void;
	deactivate(): void;
}

class StarMist implements MistAPI {
	private canvas: HTMLCanvasElement;
	private ctx: CanvasRenderingContext2D;
	private particles: Particle[] = [];
	private phase: Phase = 'idle';
	private raf = 0;
	private t0 = 0;
	private w = 0;
	private h = 0;
	private dpr = 1;
	private signal: RGB = [74, 128, 184];
	private gutter = { x: 0, y: 0 };
	private targets: { x: number; y: number }[] = [];
	private onBurstDone?: () => void;
	private onRecallDone?: () => void;
	private retargeted = false; // burst 收敛阶段是否已重取过目标坐标

	constructor(canvas: HTMLCanvasElement) {
		this.canvas = canvas;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('2d context unavailable');
		this.ctx = ctx;
		this.signal = readSignal();
		this.resize();
		window.addEventListener('resize', () => { this.resize(); if (this.phase !== 'idle') this.retarget(); }, { passive: true });
		document.addEventListener('wb:theme-change', () => { this.signal = readSignal(); });
		try {
			new MutationObserver(() => { this.signal = readSignal(); })
				.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		} catch { /* noop */ }
	}

	private resize(): void {
		this.dpr = DPR();
		this.w = window.innerWidth;
		this.h = window.innerHeight;
		this.canvas.width = Math.floor(this.w * this.dpr);
		this.canvas.height = Math.floor(this.h * this.dpr);
		this.canvas.style.width = this.w + 'px';
		this.canvas.style.height = this.h + 'px';
		this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		// 书缝：视口水平中线、略偏下，作为星雾的发射源 / 回流终点
		this.gutter = { x: this.w * 0.5, y: this.h * 0.58 };
	}

	private readTargets(): void {
		const field = document.querySelector('.star-field');
		if (!field) { this.targets = []; return; }
		this.targets = Array.from(field.querySelectorAll<HTMLElement>('.star-node')).map((el) => {
			const r = el.getBoundingClientRect();
			return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
		});
	}

	retarget(): void { this.readTargets(); }

	private build(): void {
		this.readTargets();
		const narrow = this.w < PHONE_MAX;
		const total = narrow ? 90 : 220; // 更密粒子
		const sparkCount = Math.min(this.targets.length * 12 + 30, Math.floor(total * 0.62));
		const g = this.gutter;
		this.particles = Array.from({ length: total }, (_, i) => {
			const isSpark = i < sparkCount;
			const seed = Math.random();
			const target = isSpark && this.targets.length
				? this.targets[i % this.targets.length]
				: { x: this.w * (0.12 + Math.random() * 0.76), y: this.h * (0.12 + Math.random() * 0.7) };
			const jitterX = (Math.random() - 0.5) * this.w * 0.16;
			const upY = -this.h * (0.12 + Math.random() * 0.22);
			return {
				x: g.x + (Math.random() - 0.5) * 26,
				y: g.y + (Math.random() - 0.5) * 18,
				sx: g.x + (Math.random() - 0.5) * 26,
				sy: g.y + (Math.random() - 0.5) * 18,
				tx: target.x, ty: target.y,
				midX: g.x + jitterX, midY: g.y + upY,
				cx: target.x, cy: target.y,
				vx: (Math.random() - 0.5) * 0.24,
				vy: (Math.random() - 0.5) * 0.24,
				r: isSpark ? 0.9 + Math.random() * 1.6 : 0.6 + Math.random() * 1.4,
				a: isSpark ? 0.5 + Math.random() * 0.5 : 0.16 + Math.random() * 0.3,
				role: isSpark ? 'spark' : 'mist',
				hist: [],
				histMax: isSpark ? 4 + Math.floor(Math.random() * 3) : 2, // 4–6 个历史点拖尾
				seed, arrived: false,
				targetIndex: i % Math.max(1, this.targets.length),
			} as Particle;
		});
	}

	private pushHist(p: Particle): void {
		p.hist.push({ x: p.x, y: p.y });
		if (p.hist.length > p.histMax) p.hist.shift();
	}

	private drawParticle(p: Particle, alphaScale: number): void {
		const a = p.a * alphaScale;
		if (a <= 0.01) return;
		// 拖尾：历史点连成渐隐线，收敛阶段随到达渐短
		if (p.hist.length > 1 && p.role === 'spark') {
			const tail = p.arrived ? Math.max(1, Math.floor(p.hist.length * 0.5)) : p.hist.length;
			for (let k = 1; k < tail; k++) {
				const h0 = p.hist[p.hist.length - k - 1];
				const h1 = p.hist[p.hist.length - k];
				if (!h0 || !h1) continue;
				this.ctx.beginPath();
				this.ctx.moveTo(h0.x, h0.y);
				this.ctx.lineTo(h1.x, h1.y);
				this.ctx.strokeStyle = rgba(this.signal, a * (1 - k / (tail + 1)) * 0.5);
				this.ctx.lineWidth = Math.max(0.4, p.r * 0.6);
				this.ctx.stroke();
			}
		}
		// 光尘核心 + 柔光
		const glow = this.ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.2);
		glow.addColorStop(0, rgba(WHITE, a * 0.9));
		glow.addColorStop(0.35, rgba(this.signal, a * 0.7));
		glow.addColorStop(1, rgba(this.signal, 0));
		this.ctx.fillStyle = glow;
		this.ctx.beginPath();
		this.ctx.arc(p.x, p.y, p.r * 3.2, 0, Math.PI * 2);
		this.ctx.fill();
		this.ctx.fillStyle = rgba(WHITE, a);
		this.ctx.beginPath();
		this.ctx.arc(p.x, p.y, p.r * 0.6, 0, Math.PI * 2);
		this.ctx.fill();
	}

	private loop = (now: number): void => {
		this.raf = 0;
		if (this.phase === 'idle') return;
		const el = now - this.t0;
		this.ctx.clearRect(0, 0, this.w, this.h);

		if (this.phase === 'burst') {
			const dur = 2000;
			const t = Math.min(1, el / dur);
			// 收敛阶段开始（t≈0.42）时重取一次星标坐标：此时书本压暗 / 星图浮起的
			// CSS 3D 过渡已基本结束，避免粒子聚到过渡前的旧坐标。
			if (t >= 0.42 && !this.retargeted) {
				this.retargeted = true;
				this.readTargets();
				if (this.targets.length) {
					for (const p of this.particles) {
						if (p.role !== 'spark') continue;
						const tgt = this.targets[p.targetIndex % this.targets.length];
						p.tx = tgt.x; p.ty = tgt.y;
					}
				}
			}
			// 两阶段：前半上飘发散，后半收敛到星标
			for (const p of this.particles) {
				if (t < 0.42) {
					const u = easeOut(t / 0.42);
					p.x = lerp(p.sx, p.midX, u);
					p.y = lerp(p.sy, p.midY, u);
				} else {
					const u = easeInOut((t - 0.42) / 0.58);
					p.x = lerp(p.midX, p.tx, u);
					p.y = lerp(p.midY, p.ty, u);
				}
				this.pushHist(p);
				this.drawParticle(p, 1);
			}
			if (t >= 1) {
				for (const p of this.particles) { p.x = p.tx; p.y = p.ty; p.cx = p.tx; p.cy = p.ty; p.arrived = p.role === 'spark'; }
				this.phase = 'ambient';
				this.t0 = now;
				document.querySelector('.star-field')?.classList.add('stars-lit');
				this.onBurstDone?.(); this.onBurstDone = undefined;
			}
		} else if (this.phase === 'ambient') {
			// 常驻雾：慢速漂移；spark 到达后渐隐为星标周围微光
			for (const p of this.particles) {
				p.vx += (Math.random() - 0.5) * 0.02;
				p.vy += (Math.random() - 0.5) * 0.02;
				p.vx = Math.max(-0.5, Math.min(0.5, p.vx));
				p.vy = Math.max(-0.5, Math.min(0.5, p.vy));
				p.x += p.vx; p.y += p.vy;
				// 轻微回拉到中心，避免飘出屏幕
				p.x += (p.cx - p.x) * 0.006;
				p.y += (p.cy - p.y) * 0.006;
				if (p.role === 'spark') this.pushHist(p);
				this.drawParticle(p, p.role === 'spark' ? 0.5 : 1);
			}
		} else if (this.phase === 'recall') {
			const dur = 750; // 逆向 0.75s，比正向短
			const t = Math.min(1, el / dur);
			const u = easeInOut(t);
			for (const p of this.particles) {
				// 从回流起点的快照（p.sx/p.sy）确定性插值回书缝，复用同一批粒子、不重建
				p.x = lerp(p.sx, this.gutter.x, u);
				p.y = lerp(p.sy, this.gutter.y, u);
				this.pushHist(p);
				this.drawParticle(p, 1 - t * 0.85);
			}
			if (t >= 1) {
				this.finishRecall();
			}
		}
		if (this.phase !== 'idle') this.raf = requestAnimationFrame(this.loop);
	};

	private finishRecall(): void {
		this.phase = 'idle';
		if (this.raf) cancelAnimationFrame(this.raf);
		this.raf = 0;
		this.ctx.clearRect(0, 0, this.w, this.h);
		this.canvas.classList.remove('is-active');
		document.querySelector('.star-field')?.classList.remove('stars-lit');
		this.onRecallDone?.(); this.onRecallDone = undefined;
	}

	burst(onDone?: () => void): void {
		if (reduced()) { onDone?.(); return; }
		this.readTargets();
		this.build();
		this.retargeted = false;
		this.canvas.classList.add('is-active');
		this.phase = 'burst';
		this.t0 = performance.now();
		this.onBurstDone = onDone;
		if (!this.raf) this.raf = requestAnimationFrame(this.loop);
	}

	// 刷新 / 直达星盘：不做动画，静态常驻雾 + 星野直接点亮
	showStatic(): void {
		if (reduced()) return;
		this.readTargets();
		this.build();
		for (const p of this.particles) {
			p.x = p.tx; p.y = p.ty; p.cx = p.tx; p.cy = p.ty; p.arrived = true;
		}
		this.canvas.classList.add('is-active');
		this.phase = 'ambient';
		this.t0 = performance.now();
		document.querySelector('.star-field')?.classList.add('stars-lit');
		if (!this.raf) this.raf = requestAnimationFrame(this.loop);
	}

	recall(onDone?: () => void): void {
		if (reduced() || this.phase === 'idle') { this.finishRecall(); onDone?.(); return; }
		// 复用同一批粒子：记录当前位置作为回流起点
		this.particles.forEach((p) => { p.sx = p.x; p.sy = p.y; p.hist = []; });
		this.phase = 'recall';
		this.t0 = performance.now();
		this.onRecallDone = onDone;
		if (!this.raf) this.raf = requestAnimationFrame(this.loop);
	}

	deactivate(): void {
		this.phase = 'idle';
		if (this.raf) cancelAnimationFrame(this.raf);
		this.raf = 0;
		this.ctx.clearRect(0, 0, this.w, this.h);
		this.canvas.classList.remove('is-active');
		document.querySelector('.star-field')?.classList.remove('stars-lit');
	}
}

declare global {
	interface Window { __starMist?: MistAPI; }
}

export function initStarMist(): void {
	const canvas = document.getElementById('star-mist') as HTMLCanvasElement | null;
	if (!canvas) return;
	try { window.__starMist = new StarMist(canvas); }
	catch (e) { console.warn('[star-mist] 初始化失败', e); }
}
