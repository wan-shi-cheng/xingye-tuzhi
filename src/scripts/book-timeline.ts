// 书本统一时间轴（运行时编排层：原生 rAF + 共享 t0 的阶段表）
// ---------------------------------------------------------------------------
// 目的：把原先散落在 CSS keyframe + 多个 setTimeout 的动画，收敛为**一条共享 t0 的阶段表**。
//   · 开场  INTRO   落定 → 掠射光 → 封面翻开(双面) → 双页原地浮现 → 暗场退去
//   · 正向  FLIP    右页翻起（双面页片：正面目录纸背 / 背面星野微光）＋ 星雾从书缝涌出
//   · 逆向  RETURN  星雾回流 ＋ 右页逆向翻回
// 每个阶段是纯函数式 step(p)，p∈[0,1]；共享 t0 保证「起 / 中 / 收」严格对齐星雾 burst。
//
// 确定性设计：
//   · 所有 transform 写**完整字符串**，不拼接易错的 calc(数字*角度)；
//   · 触发型阶段（星雾 burst / recall）标 once，只触发一次；
//   · 完成信号来自 Sequence 自身的 total，不用外部 setTimeout，避免两处时长常量漂移；
//   · done() 可叠加多个回调（内部清样式 + 外部状态通知依次执行）；
//   · settle() 把每个视觉 step 直接推到 p=1 且不触发 once，供 skip / reduced-motion 静态帧降级；
//   · 收尾先加 boot-done 再清内联样式，避免 CSS `.boot` 初始态抢跑造成一帧闪烁。
// 无 JS：本模块不加载，.bk-intro 由 CSS 保持 display:none，直接落目录双页静态帧。

import { getBookScene, type BookSceneAPI } from './book-scene';

// 3D 场景异步就绪：就绪前的帧直接跳过，就绪后由下一次 setCover 补齐当前角度。
// three 是懒加载的大块，开场不应为它阻塞；晚到一两百毫秒不影响观感。
let sceneApi: BookSceneAPI | null = null;
void getBookScene().then((s) => { sceneApi = s; });

type Easing = (t: number) => number;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutCubic: Easing = (t) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic: Easing = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeInOutQuint: Easing = (t) => (t < 0.5 ? 16 * Math.pow(t, 5) : 1 - Math.pow(-2 * t + 2, 5) / 2);
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Step {
	at: number;
	dur: number;
	tick: (p: number) => void;
	once?: boolean;
	fired?: boolean;
}

/** 一条时间轴：所有阶段共享 t0，逐帧按阶段表求值；完成由自身 total 判定。 */
class Sequence {
	private steps: Step[] = [];
	private total = 0;
	private raf = 0;
	private t0 = 0;
	private finished = false;
	private doneFns: (() => void)[] = [];

	/** 注册一个补间阶段；dur=0 时作为「到点即完成」的阶段。 */
	add(at: number, dur: number, tick: (p: number) => void, once = false): this {
		this.steps.push({ at, dur, tick, once, fired: false });
		this.total = Math.max(this.total, at + dur);
		return this;
	}
	/** 只延长总时长、不注册阶段（用于「收」阶段等星雾收敛）。 */
	until(ms: number): this {
		this.total = Math.max(this.total, ms);
		return this;
	}
	/** 叠加完成回调（不覆盖）；finish 时按注册顺序执行。 */
	done(fn: () => void): this {
		this.doneFns.push(fn);
		return this;
	}
	play(): void {
		if (this.finished) return;
		this.t0 = performance.now();
		this.raf = requestAnimationFrame(this.frame);
	}
	private frame = (now: number): void => {
		if (this.finished) return;
		const el = now - this.t0;
		for (const s of this.steps) {
			if (s.once) {
				if (!s.fired && el >= s.at) { s.fired = true; s.tick(1); }
				continue;
			}
			const local = el - s.at;
			const p = s.dur <= 0 ? (local >= 0 ? 1 : 0) : (local <= 0 ? 0 : clamp01(local / s.dur));
			s.tick(p);
		}
		if (el >= this.total) { this.finish(); return; }
		this.raf = requestAnimationFrame(this.frame);
	};
	/** 立即到终态：视觉阶段推到 p=1，once 不触发，不播动画。 */
	settle(): void {
		if (this.finished) return;
		for (const s of this.steps) {
			if (s.once) continue;
			s.tick(1);
		}
		this.finish();
	}
	/** 打断（不执行完成回调），用于被新动画抢占。 */
	cancel(): void {
		if (this.finished) return;
		if (this.raf) cancelAnimationFrame(this.raf);
		this.raf = 0;
		this.finished = true;
	}
	private finish(): void {
		if (this.finished) return;
		this.finished = true;
		if (this.raf) cancelAnimationFrame(this.raf);
		this.raf = 0;
		for (const fn of this.doneFns) fn();
	}
}

export interface FlipHooks {
	onMistBurst: () => void;
	onMistRecall: () => void;
}
export interface BookTimeline {
	playIntro(onDone: () => void): void;
	skipIntro(): void;
	playFlip(onDone: () => void): void;
	playReturn(onDone: () => void): void;
	readonly busy: boolean;
}

type Kind = 'intro' | 'flip' | 'return';

export function createBookTimeline(hooks: FlipHooks): BookTimeline {
	let current: Sequence | null = null;
	let introActive = false;

	const $ = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
		document.getElementById(id) as T | null;

	/** 统一启动：先结清仍在进行的开场（保证 boot-done 落地），再接管时间轴。 */
	function run(seq: Sequence, onDone: () => void, kind: Kind): void {
		if (introActive && current) current.settle(); // → 触发 intro 的完成链（清样式 + finishIntro）
		if (current) current.cancel();
		current = seq;
		if (kind === 'intro') introActive = true;
		seq.done(() => {
			if (kind === 'intro') introActive = false;
			current = null;
			onDone();
		});
		if (reduced()) {
			if (kind === 'flip') hooks.onMistBurst();
			if (kind === 'return') hooks.onMistRecall();
			seq.settle();
		} else {
			seq.play();
		}
	}

	// ---- 开场：同一本书「封面翻开 → 双页原地浮现 → 暗场退去」 -------------
	// 与旧版的区别：不再让 .bk-intro 整层淡出；封面（双面页片）全程留在场上，
	// 双页不做任何位移 / 裁切 / 俯仰变化，只原地淡显，且与封面翻开同步收束 ——
	// 封面翻到位之后不再有任何页面动作，彻底消除「翻完又滑一下」的观感。
	function introSeq(): Sequence {
		const stage = $('bkcv-stage');
		const rig = $('bkcv-rig');
		const sheen = $('bkcv-sheen');
		const cover = $('bkcv-cover');
		const spread = $('bk-spread');
		const veil = $('bkcv-veil');
		const contacts = stage
			? Array.from(stage.querySelectorAll<HTMLElement>('.bkcv-contact'))
			: [];
		const [c3, c2, c1] = contacts; // DOM 顺序 c3 / c2 / c1

		const s = new Sequence();

		// 1) 落定（0.9s）；三层接触阴影由散到实，卖出重量
		s.add(0, 900, (raw) => {
			const p = easeOutCubic(raw);
			sceneApi?.setCover(0, true);
			if (rig) {
				rig.style.opacity = String(p);
				rig.style.transform = `translateY(${lerp(-52, 0, p).toFixed(2)}px) scale(${lerp(1.035, 1, p).toFixed(4)})`;
			}
			if (c3) {
				c3.style.opacity = String(lerp(0.12, 0.72, p));
				c3.style.filter = `blur(${lerp(34, 28, p).toFixed(1)}px)`;
				c3.style.transform = `translateX(-50%) scale(${lerp(0.86, 1, p).toFixed(4)})`;
			}
			if (c2) {
				c2.style.opacity = String(lerp(0.16, 0.82, p));
				c2.style.filter = `blur(${lerp(22, 16, p).toFixed(1)}px)`;
				c2.style.transform = `translateX(-50%) scale(${lerp(0.9, 1, p).toFixed(4)})`;
			}
			if (c1) {
				c1.style.opacity = String(lerp(0.2, 0.9, p));
				c1.style.filter = `blur(${lerp(12, 8, p).toFixed(1)}px)`;
				c1.style.transform = `translateX(-50%) scale(${lerp(0.94, 1, p).toFixed(4)})`;
			}
		});

		// 2) 掠射光扫过一次：盲压同心弧在斜光下才显形
		s.add(760, 1500, (p) => {
			if (!sheen) return;
			sheen.style.transform = `translateX(${lerp(-120, 120, p).toFixed(2)}%)`;
			const fade = p < 0.18 ? p / 0.18 : p > 0.82 ? (1 - p) / 0.18 : 1;
			sheen.style.opacity = String(clamp01(fade));
		});

		// 3) 封面启封（1250–2450）：绕书脊 0 → -176°。
		//    双面页片：0–90° 见布面烫印，90–176° 见背面环衬，全程可观测；
		//    翻动中受光略暗、摊平后回升，封面绝不淡出或销毁。
		//    右半目录始终由同一份 CSS DOM 渲染，用 clip-path 沿封面自由缘
		//    逐帧揭开 —— 全程单源，没有「两份目录交接」造成的重排卡顿。
		s.add(1250, 1200, (raw) => {
			const p = easeInOutCubic(raw);
			const deg = lerp(0, -176, p);
			const edgeX = sceneApi?.setCover(deg, true);
			if (spread) {
				spread.style.opacity = '1';
				spread.style.boxShadow = 'none';
				const left = spread.querySelector<HTMLElement>('.bk-page-left');
				const right = spread.querySelector<HTMLElement>('.bk-page-right');
				if (left) left.style.opacity = '0';
				if (right && typeof edgeX === 'number') {
					const rb = right.getBoundingClientRect();
					const clip = clamp01((edgeX - rb.left) / Math.max(1, rb.width));
					right.style.clipPath = `inset(0 0 0 ${(clip * 100).toFixed(2)}%)`;
				}
			}
			if (!cover) return;
			cover.style.transform = `rotateY(${deg.toFixed(2)}deg)`;
			const dip = Math.sin(Math.PI * p);
			cover.style.filter = `brightness(${(1 - 0.2 * dip).toFixed(3)})`;
		});

		// 4) 左页与双页投影在封面翻至左侧时缓入（1700–2450）：
		//    纸页零位移、零裁切，投影随左页进度渐显，避免合拢态双层阴影。
		s.add(1700, 750, (raw) => {
			const p = easeInOutCubic(raw);
			if (!spread) return;
			const left = spread.querySelector<HTMLElement>('.bk-page-left');
			if (left) left.style.opacity = p.toFixed(3);
			spread.style.boxShadow =
				`0 28px 62px rgba(6,18,32,${(0.4 * p).toFixed(3)}), 0 6px 18px rgba(6,18,32,${(0.3 * p).toFixed(3)})`;
		});

		// 5) 只淡出「暗场」：书本与封面本体常驻，开场层不再整层 opacity 归零
		s.add(2000, 950, (raw) => {
			if (!veil) return;
			veil.style.opacity = String(1 - easeInOutCubic(raw));
		});

		// 完成链：先落 boot-done 与终态锚点类，再清内联样式（顺序不可换，否则一帧闪烁）
		s.done(() => {
			document.documentElement.classList.add('boot-done');
			// 清掉逐帧内联样式后，由 boot-done / is-landed / is-unsealed 提供终态：
			// 书已落定、封面已摊平、暗场已退，封面书壳作为封皮底衬留在纸页之下。
			stage?.classList.add('is-landed', 'is-unsealed');
			sceneApi?.setCover(-176, true);
			if (veil) veil.style.removeProperty('opacity');
			if (spread) {
				spread.style.removeProperty('opacity');
				spread.style.removeProperty('box-shadow');
				for (const pg of spread.querySelectorAll<HTMLElement>('.bk-page-left, .bk-page-right')) {
					pg.style.removeProperty('opacity');
					pg.style.removeProperty('clip-path');
				}
				// 下面两项兼容旧内联残留：本版时间轴已不再写 transform / clip-path
				spread.style.removeProperty('transform');
				spread.style.removeProperty('clip-path');
			}
			if (cover) { cover.style.removeProperty('transform'); cover.style.removeProperty('filter'); }
			if (rig) { rig.style.removeProperty('opacity'); rig.style.removeProperty('transform'); }
			if (sheen) { sheen.style.removeProperty('opacity'); sheen.style.removeProperty('transform'); }
			for (const c of contacts) {
				c.style.removeProperty('opacity');
				c.style.removeProperty('filter');
				c.style.removeProperty('transform');
			}
		});
		return s;
	}

	// ---- 正向翻页：右页双面页片翻起 + 星雾涌出 -----------------------------
	function flipSeq(): Sequence {
		const leaf = $('bk-turn-leaf');
		const face = leaf?.querySelector<HTMLElement>('.bk-turn-leaf-face') ?? null;
		const s = new Sequence();

		// 起/中/收：900ms 五次缓动，翻过 90° 后背面（星野微光）朝向访客
		s.add(0, 900, (raw) => {
			const p = easeInOutQuint(raw);
			if (!leaf) return;
			leaf.style.transform = `rotateY(${lerp(0, -168, p).toFixed(2)}deg)`;
			leaf.style.opacity = String(raw < 0.06 ? raw / 0.06 : raw > 0.82 ? (1 - raw) / 0.18 : 1);
			if (face) face.style.filter = `brightness(${lerp(1, 0.62, p).toFixed(3)})`;
		});

		// 与星雾同起：页片离缝的瞬间星雾从书缝涌出（星雾自身 2000ms 收敛）
		s.add(120, 0, () => hooks.onMistBurst(), true);
		// 「收」边界：与星雾收敛完成同刻结束
		s.until(2000);

		s.done(() => cleanLeaf(leaf, face));
		return s;
	}

	// ---- 逆向返回：星雾回流 + 右页翻回 -------------------------------------
	function returnSeq(): Sequence {
		const leaf = $('bk-turn-leaf');
		const face = leaf?.querySelector<HTMLElement>('.bk-turn-leaf-face') ?? null;
		const s = new Sequence();

		s.add(0, 0, () => hooks.onMistRecall(), true);
		s.add(0, 760, (raw) => {
			const p = easeInOutCubic(raw);
			if (!leaf) return;
			leaf.style.transform = `rotateY(${lerp(-168, 0, p).toFixed(2)}deg)`;
			leaf.style.opacity = String(raw < 0.45 ? raw / 0.45 : (1 - raw) / 0.55);
			if (face) face.style.filter = `brightness(${lerp(0.62, 1, p).toFixed(3)})`;
		});
		s.done(() => cleanLeaf(leaf, face));
		return s;
	}

	function cleanLeaf(leaf: HTMLElement | null, face: HTMLElement | null): void {
		if (leaf) { leaf.style.removeProperty('transform'); leaf.style.removeProperty('opacity'); }
		if (face) face.style.removeProperty('filter');
	}

	return {
		get busy(): boolean {
			return current !== null;
		},
		playIntro(onDone: () => void): void {
			run(introSeq(), onDone, 'intro');
		},
		skipIntro(): void {
			if (introActive && current) current.settle();
		},
		playFlip(onDone: () => void): void {
			run(flipSeq(), onDone, 'flip');
		},
		playReturn(onDone: () => void): void {
			run(returnSeq(), onDone, 'return');
		},
	};
}