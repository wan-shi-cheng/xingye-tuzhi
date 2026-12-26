// 书的场所与星野：一个 three.js 场景承载全部「背景 + 封面」。
//
// 之前背景是 CSS 渐变拼的观星台、封面是 CSS 3D 平面，两者在不同层里各自变换，
// 书一翻开就露馅（背景没有透视、封面没有厚度、光影对不上）。这里改成同一个
// 透视相机下的一套几何：星空、拱窗、流云、斜射天光、书案、封面页片、星尘星云。
//
// 分工仍然是清楚的：
//   · three.js 只画「看得见的东西」——背景与封面，不承载任何文字内容；
//   · 书页（序言、目录、文章标题）仍是 DOM，翻开后接管，可选中、可键盘、可读屏；
//   · 相机在「书桌」与「星空」之间推移，把两者缝成一个连续空间。
//
// 时序不在这里：开场 / 翻页的节奏仍由 book-timeline.ts 的一条时间轴驱动，
// 这里只提供 setCover() / setView() 两个接口，接收「此刻该是什么状态」。

import { AUTHOR } from '../consts';
import { isPhone } from '../utils/viewport';

type Vec3 = [number, number, number];
export type BookSceneAPI = {
	// 返回封面自由缘投影到屏幕的 x 像素，供右页 clip-path 精确揭开
	setCover: (angleDeg: number, visible: boolean) => number;
	setView: (view: 'toc' | 'stars', instant?: boolean) => void;
	reset: () => void;
};

// 相机两端：书桌（正对摊开的书）与星空（推入画面深处）
const CAM_DESK = { z: 19.2, y: 0.4, fov: 30, lookY: 0, lookZ: 0 };
const CAM_STARS = { z: 5.2, y: 0.9, fov: 54, lookY: 0.7, lookZ: -6 };

// 书在世界里的尺寸：宽 11.2、高 8（比例对齐 .bk-spread 的 1120×660 上下）
const BOOK_W = 11.2;
const BOOK_H = 6.6;

let api: BookSceneAPI | null = null;
let booting: Promise<BookSceneAPI | null> | null = null;

export function getBookScene(): Promise<BookSceneAPI | null> {
	// 手机端不加载 three（725KB + WebGL）：窄屏版式是两张卡 + 静态晨光天空，
	// 星野页改用 .bk-deepspace 的 CSS 深空。首次调用时就按视口定，旋转不重载。
	if (isPhone()) return Promise.resolve(null);
	if (!booting) booting = create();
	return booting;
}

async function create(): Promise<BookSceneAPI | null> {
	const canvas = document.querySelector<HTMLCanvasElement>('[data-book3d]');
	if (!canvas) return null;

	// 失败兜底：撤掉首帧的 .bk3d，旧的 CSS 观景台重新参与渲染
	const bail = (): null => {
		document.documentElement.classList.remove('bk3d', 'bk-stars');
		return null;
	};

	const THREE = await import('three').catch(() => null);
	if (!THREE) return bail();

	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	let renderer: import('three').WebGLRenderer;
	try {
		renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
	} catch {
		return bail(); // 无 WebGL：CSS 场景兜底
	}
	// 软件渲染（无头 / 无独显）下大平面很吃填充率，上限压到 1.3
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.3));
	renderer.outputColorSpace = THREE.SRGBColorSpace;

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(CAM_DESK.fov, 1, 0.1, 200);
	camera.position.set(0, CAM_DESK.y, CAM_DESK.z);
	camera.lookAt(0, CAM_DESK.lookY, CAM_DESK.lookZ);

	// ---------- 纹理：全部用 canvas 现画，不依赖外部图片 ----------
	const C = (w: number, h: number) => {
		const c = document.createElement('canvas');
		c.width = w; c.height = h;
		return { c, ctx: c.getContext('2d')! };
	};

	// 深空：偏紫近黑底（JWST Carina「Star Field」#0c0f1f），非传统天文馆海军蓝。
	// 左上电离冷云、右下尘埃暖云、一条斜向暗尘带切割出前后景，星点按波长分冷暖。
	function skyTexture() {
		const { c, ctx } = C(1024, 640);
		const g = ctx.createRadialGradient(512, 290, 20, 512, 290, 640);
		g.addColorStop(0, '#131637');
		g.addColorStop(0.42, '#0c0f1f');
		g.addColorStop(0.78, '#080a16');
		g.addColorStop(1, '#04050c');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, 1024, 640);

		// 短波电离气体：偏左上，冷青蓝
		const ion = ctx.createRadialGradient(330, 220, 10, 330, 220, 420);
		ion.addColorStop(0, 'rgba(79, 127, 196, 0.18)');
		ion.addColorStop(0.6, 'rgba(111, 179, 184, 0.05)');
		ion.addColorStop(1, 'rgba(79, 127, 196, 0)');
		ctx.fillStyle = ion;
		ctx.fillRect(0, 0, 1024, 640);

		// 长波星际尘埃：偏右下边缘，窄亮边而非大面积闷棕
		const dust = ctx.createRadialGradient(820, 460, 10, 820, 460, 280);
		dust.addColorStop(0, 'rgba(224, 154, 82, 0.13)');
		dust.addColorStop(0.45, 'rgba(168, 86, 47, 0.04)');
		dust.addColorStop(1, 'rgba(168, 86, 47, 0)');
		ctx.fillStyle = dust;
		ctx.fillRect(0, 0, 1024, 640);

		// 暗尘带：斜向近黑遮挡，让画面读作观测图而非均匀铺满的渐变壁纸
		ctx.save();
		ctx.translate(512, 320);
		ctx.rotate(-0.42);
		const lane = ctx.createLinearGradient(0, -130, 0, 130);
		lane.addColorStop(0, 'rgba(4, 5, 12, 0)');
		lane.addColorStop(0.45, 'rgba(4, 5, 12, 0.44)');
		lane.addColorStop(0.55, 'rgba(4, 5, 12, 0.44)');
		lane.addColorStop(1, 'rgba(4, 5, 12, 0)');
		ctx.fillStyle = lane;
		ctx.fillRect(-700, -130, 1400, 260);
		ctx.restore();

		// 星点：月白 70% / 电离青蓝 20% / 尘埃琥珀 10%；落在暗尘带内则压暗
		for (let i = 0; i < 520; i++) {
			const x = Math.random() * 1024, y = Math.random() * 640;
			const r = Math.random() < 0.86 ? Math.random() * 0.9 + 0.35 : Math.random() * 1.7 + 1;
			const a = 0.25 + Math.random() * 0.65;
			const k = Math.random();
			const tint = k < 0.70 ? '226,244,245' : k < 0.90 ? '127,168,220' : '224,154,82';
			const dy = (x - 512) * 0.4078 + (y - 320) * 0.9131;
			const dim = Math.abs(dy) < 70 ? 0.55 : 1;
			ctx.fillStyle = `rgba(${tint}, ${(a * dim).toFixed(2)})`;
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
		}
		return new THREE.CanvasTexture(c);
	}

	// 晨光天空：书桌所处的白天。翻开后与深空交叉淡入，同一个天空的两个时刻。
	function skyWarmTexture() {
		const { c, ctx } = C(1024, 640);
		const g = ctx.createLinearGradient(0, 0, 0, 640);
		g.addColorStop(0, '#cbe4f8');
		g.addColorStop(0.40, '#e2f0fc');
		g.addColorStop(0.74, '#f4faff');
		g.addColorStop(1, '#ffffff');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, 1024, 640);
		// 左上光源的暖白晕
		const r = ctx.createRadialGradient(210, 80, 8, 210, 80, 540);
		r.addColorStop(0, 'rgba(255, 247, 234, 0.62)');
		r.addColorStop(0.5, 'rgba(255, 247, 234, 0.20)');
		r.addColorStop(1, 'rgba(255, 247, 234, 0)');
		ctx.fillStyle = r;
		ctx.fillRect(0, 0, 1024, 640);
		// 白天也留几颗极淡的星，暗示这里本来就是观星的地方
		for (let i = 0; i < 70; i++) {
			ctx.fillStyle = `rgba(150, 190, 228, ${(0.10 + Math.random() * 0.12).toFixed(2)})`;
			ctx.beginPath();
			ctx.arc(Math.random() * 1024, Math.random() * 480, Math.random() * 0.9 + 0.3, 0, Math.PI * 2);
			ctx.fill();
		}
		return new THREE.CanvasTexture(c);
	}

	// 拱窗：细石柱框 + 竖棂 + 横棂，只画线留空，透出后面的星空
	function archTexture() {
		const W = 1400, H = 1000;
		const { c, ctx } = C(W, H);
		ctx.clearRect(0, 0, W, H);
		const cx = W / 2;
		const top = 120, bottom = H - 10;
		const halfW = 460;
		// 拱顶半径
		const radius = halfW;

		ctx.strokeStyle = 'rgba(74, 110, 148, 0.30)';
		ctx.lineWidth = 9;
		ctx.beginPath();
		ctx.moveTo(cx - halfW, bottom);
		ctx.lineTo(cx - halfW, top + radius * 0.7);
		ctx.arc(cx, top + radius * 0.7, radius, Math.PI, 0);
		ctx.lineTo(cx + halfW, bottom);
		ctx.stroke();

		// 竖棂三道
		ctx.lineWidth = 3.6;
		ctx.strokeStyle = 'rgba(74, 110, 148, 0.18)';
		for (const k of [-0.52, 0, 0.52]) {
			const x = cx + k * halfW;
			ctx.beginPath();
			ctx.moveTo(x, top + radius * 0.7 - Math.sqrt(Math.max(0, radius * radius - (k * halfW) ** 2)) * 0.92);
			ctx.lineTo(x, bottom);
			ctx.stroke();
		}
		// 横棂两道
		for (const y of [0.42, 0.68]) {
			ctx.beginPath();
			ctx.moveTo(cx - halfW, top + (bottom - top) * y);
			ctx.lineTo(cx + halfW, top + (bottom - top) * y);
			ctx.stroke();
		}
		// 拱顶外圈一道淡光
		ctx.strokeStyle = 'rgba(120, 156, 190, 0.16)';
		ctx.lineWidth = 22;
		ctx.beginPath();
		ctx.arc(cx, top + radius * 0.7, radius + 26, Math.PI, 0);
		ctx.stroke();
		return new THREE.CanvasTexture(c);
	}

	// 云：几团柔边雾，横着铺在拱窗外
	function cloudTexture(seed: number) {
		const { c, ctx } = C(760, 260);
		for (let i = 0; i < 26; i++) {
			const x = 80 + Math.random() * 600;
			const y = 90 + Math.random() * 110;
			const r = 46 + Math.random() * 96;
			const a = 0.05 + Math.random() * 0.09;
			const g = ctx.createRadialGradient(x, y, 0, x, y, r);
			g.addColorStop(0, `rgba(255, 255, 255, ${(a * 1.5).toFixed(3)})`);
			g.addColorStop(1, 'rgba(255, 255, 255, 0)');
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
		}
		const t = new THREE.CanvasTexture(c);
		t.userData = { seed };
		return t;
	}

	// 斜射天光：左上斜向的暖白光柱
	function beamTexture() {
		const W = 900, H = 1100;
		const { c, ctx } = C(W, H);
		const g = ctx.createLinearGradient(W * 0.62, 0, W * 0.06, H);
		g.addColorStop(0, 'rgba(255, 243, 232, 0.20)');
		g.addColorStop(0.42, 'rgba(255, 240, 226, 0.09)');
		g.addColorStop(1, 'rgba(255, 236, 220, 0)');
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.moveTo(W * 0.42, 0);
		ctx.lineTo(W * 0.86, 0);
		ctx.lineTo(W * 0.30, H);
		ctx.lineTo(0, H);
		ctx.closePath();
		ctx.fill();
		return new THREE.CanvasTexture(c);
	}

	// 书案：深色木面 + 一道反光 + 远处渐隐
	function deskTexture() {
		const { c, ctx } = C(1024, 512);
		const g = ctx.createLinearGradient(0, 0, 0, 512);
		g.addColorStop(0, 'rgba(20, 34, 48, 0.0)');
		g.addColorStop(0.35, 'rgba(18, 31, 44, 0.55)');
		g.addColorStop(1, 'rgba(9, 17, 26, 0.94)');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, 1024, 512);
		// 木纹
		ctx.globalAlpha = 0.10;
		for (let i = 0; i < 70; i++) {
			ctx.strokeStyle = i % 2 ? 'rgba(148,178,206,.5)' : 'rgba(0,0,0,.4)';
			ctx.lineWidth = 0.8 + Math.random() * 1.6;
			ctx.beginPath();
			const y = Math.random() * 512;
			ctx.moveTo(0, y);
			ctx.bezierCurveTo(300, y + 14, 700, y - 12, 1024, y + 6);
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
		return new THREE.CanvasTexture(c);
	}

	// 封面：布面 + 盲压星图仪刻度 + 烫金徽记 + 竖排书名。
	// 配色与构图和 book-cover.css 的 .bkcv-* 令牌同源：桌面 3D 与降级 CSS 是同一枚藏书票。
	function coverTexture() {
		const W = 1024, H = 1208;
		const cx = W / 2;
		const { c, ctx } = C(W, H);

		// 布面底色：与 --bkcv-cloth / --bkcv-cloth-deep 同源，中心略亮、四周压深
		const g = ctx.createLinearGradient(0, 0, W, H);
		g.addColorStop(0, '#356894');
		g.addColorStop(0.58, '#1c3e5b');
		g.addColorStop(1, '#0d2135');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, W, H);

		// 布纹：经纬交叉细线 + 稀疏纤维点，不用逐像素遍历 150 万像素 ——
		// 在软件渲染（无头 / 无独显）下 getImageData 全图循环会直接卡死。
		// 6px 间距在 1440 视口下约 2.4px，不产生摩尔纹；低对比远看是布、近看有经纬。
		ctx.lineWidth = 1;
		for (let y = 0; y < H; y += 6) {
			ctx.strokeStyle = (y / 6) % 2 ? 'rgba(255,255,255,0.030)' : 'rgba(0,0,0,0.034)';
			ctx.beginPath();
			ctx.moveTo(0, y + 0.5);
			ctx.lineTo(W, y + 0.5);
			ctx.stroke();
		}
		for (let x = 0; x < W; x += 6) {
			ctx.strokeStyle = (x / 6) % 2 ? 'rgba(0,0,0,0.026)' : 'rgba(255,255,255,0.022)';
			ctx.beginPath();
			ctx.moveTo(x + 0.5, 0);
			ctx.lineTo(x + 0.5, H);
			ctx.stroke();
		}
		for (let i = 0; i < 800; i++) {
			ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.05)';
			ctx.fillRect(Math.random() * W, Math.random() * H, 1.7, 1.7);
		}

		// 中缝侧压暗（书脊方向）
		const spine = ctx.createLinearGradient(0, 0, W * 0.12, 0);
		spine.addColorStop(0, 'rgba(4, 12, 22, 0.55)');
		spine.addColorStop(1, 'rgba(4, 12, 22, 0)');
		ctx.fillStyle = spine;
		ctx.fillRect(0, 0, W * 0.12, H);

		// 烫印细框：暖金，与 --bkcv-foil 同源
		ctx.strokeStyle = 'rgba(232, 217, 138, 0.28)';
		ctx.lineWidth = 2.5;
		ctx.strokeRect(62, 62, W - 124, H - 124);
		ctx.strokeStyle = 'rgba(232, 217, 138, 0.12)';
		ctx.lineWidth = 1.2;
		ctx.strokeRect(78, 78, W - 156, H - 156);

		// 盲压同心弧（星图仪刻度）：双描边错位 1px 模拟凹槽，掠射光下才显形
		const cy = H * 0.27;
		const rings = (dy: number, color: string, lw: number) => {
			ctx.save();
			ctx.translate(0, dy);
			ctx.strokeStyle = color;
			ctx.lineWidth = lw;
			for (const r of [110, 150, 196, 240]) {
				ctx.beginPath();
				ctx.arc(cx, cy, r, 0, Math.PI * 2);
				ctx.stroke();
			}
			ctx.setLineDash([2, 10]);
			ctx.beginPath();
			ctx.arc(cx, cy, 262, 0, Math.PI * 2);
			ctx.stroke();
			ctx.setLineDash([68, 22, 34, 26, 92, 18]);
			ctx.beginPath();
			ctx.arc(cx, cy, 218, 0, Math.PI * 2);
			ctx.stroke();
			ctx.setLineDash([]);
			for (let k = 0; k < 8; k++) {
				const a = (k * Math.PI) / 4;
				ctx.beginPath();
				ctx.moveTo(cx + Math.cos(a) * 242, cy + Math.sin(a) * 242);
				ctx.lineTo(cx + Math.cos(a) * 264, cy + Math.sin(a) * 264);
				ctx.stroke();
			}
			ctx.restore();
		};
		rings(1, 'rgba(168, 201, 232, 0.11)', 1.2);   // 下亮边
		rings(-1, 'rgba(6, 18, 32, 0.48)', 1.4);      // 上暗边
		for (const [x, y, r] of [
			[cx, cy - 240, 3.2],
			[cx + 196, cy - 113, 2.6],
			[cx - 196, cy + 113, 2.6],
		]) {
			ctx.fillStyle = 'rgba(6, 18, 32, 0.55)';
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
		}

		// 四芒星徽记：暖金烫印，中心一颗嫩芽绿 = 全封面唯一点睛
		const R = 46;
		const star = (r: number, waist: number, fill: string) => {
			ctx.beginPath();
			ctx.moveTo(cx, cy - r);
			ctx.quadraticCurveTo(cx + r * waist, cy - r * waist, cx + r, cy);
			ctx.quadraticCurveTo(cx + r * waist, cy + r * waist, cx, cy + r);
			ctx.quadraticCurveTo(cx - r * waist, cy + r * waist, cx - r, cy);
			ctx.quadraticCurveTo(cx - r * waist, cy - r * waist, cx, cy - r);
			ctx.closePath();
			ctx.fillStyle = fill;
			ctx.fill();
		};
		const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 2.4);
		halo.addColorStop(0, 'rgba(232, 217, 138, 0.20)');
		halo.addColorStop(0.45, 'rgba(232, 217, 138, 0.07)');
		halo.addColorStop(1, 'rgba(232, 217, 138, 0)');
		ctx.fillStyle = halo;
		ctx.beginPath();
		ctx.arc(cx, cy, R * 2.4, 0, Math.PI * 2);
		ctx.fill();
		star(R * 1.9, 0.10, 'rgba(232, 217, 138, 0.16)');
		star(R, 0.14, 'rgba(255, 247, 196, 0.82)');
		ctx.fillStyle = '#a8d98a';
		ctx.beginPath();
		ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
		ctx.fill();

		// 竖排书名：紧贴徽记下缘（70px），暖金；逐字落笔，不依赖中文字体度量
		ctx.fillStyle = 'rgba(255, 247, 196, 0.90)';
		ctx.font = '600 74px "Songti SC", "SimSun", serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		const firstY = cy + R + 70 + 37;
		'星野图志'.split('').forEach((ch, i) => {
			ctx.fillText(ch, cx, firstY + i * 92);
		});

		// 藏书票注记：逐字排布，规避 ctx.letterSpacing 兼容问题
		const spaced = (text: string, y: number, gap: number) => {
			const chars = [...text];
			const widths = chars.map((ch) => ctx.measureText(ch).width);
			const total = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
			let x = cx - total / 2;
			ctx.textAlign = 'left';
			chars.forEach((ch, i) => {
				ctx.fillText(ch, x, y);
				x += widths[i] + gap;
			});
			ctx.textAlign = 'center';
		};
		ctx.fillStyle = 'rgba(232, 217, 138, 0.72)';
		ctx.font = '400 22px ui-monospace, Consolas, monospace';
		spaced(`${AUTHOR} · 著`, H * 0.76, 6);
		spaced('EX LIBRIS · LIBER PRIMUS', H * 0.81, 8);

		// 五相月相：与 CSS 兜底封面同源的星象注记
		const moonY = H * 0.86;
		const mx = (i: number) => cx + (i - 2) * 26;
		ctx.strokeStyle = 'rgba(232, 217, 138, 0.55)';
		ctx.fillStyle = 'rgba(232, 217, 138, 0.55)';
		ctx.lineWidth = 1.2;
		for (let i = 0; i < 5; i++) {
			const x = mx(i);
			ctx.beginPath();
			if (i === 1 || i === 3) {
				ctx.arc(x, moonY, 5, i === 1 ? Math.PI / 2 : -Math.PI / 2, i === 1 ? Math.PI * 1.5 : Math.PI / 2);
				ctx.closePath();
				ctx.fill();
			} else {
				ctx.arc(x, moonY, 5, 0, Math.PI * 2);
				if (i === 2) ctx.fill(); else ctx.stroke();
			}
		}

		// 四角压印角饰（盲压，不发亮）：与 CSS 兜底封面 .bkcv-corner 同源
		const corner = (x: number, y: number, sx: number, sy: number) => {
			ctx.save();
			ctx.translate(x, y);
			ctx.scale(sx, sy);
			for (const [dy, color] of [[-1, 'rgba(6, 18, 32, 0.50)'], [1, 'rgba(168, 201, 232, 0.12)']] as const) {
				ctx.strokeStyle = color;
				ctx.lineWidth = 1.4;
				ctx.beginPath();
				ctx.moveTo(0, 28 + dy);
				ctx.lineTo(0, dy);
				ctx.lineTo(28, dy);
				ctx.stroke();
			}
			ctx.restore();
		};
		corner(96, 96, 1, 1);
		corner(W - 96, 96, -1, 1);
		corner(96, H - 96, 1, -1);
		corner(W - 96, H - 96, -1, -1);

		// 下缘 1px 暖金书口边：把深蓝封面从同样偏暗的书案上托出来
		const edge = ctx.createLinearGradient(62, 0, W - 62, 0);
		edge.addColorStop(0, 'rgba(232, 217, 138, 0)');
		edge.addColorStop(0.08, 'rgba(232, 217, 138, 0.72)');
		edge.addColorStop(0.92, 'rgba(232, 217, 138, 0.72)');
		edge.addColorStop(1, 'rgba(232, 217, 138, 0)');
		ctx.fillStyle = edge;
		ctx.fillRect(62, H - 2, W - 124, 1.5);

		return new THREE.CanvasTexture(c);
	}

	// 环衬（封面背面）
	function endleafTexture() {
		const W = 1024, H = 1208;
		const { c, ctx } = C(W, H);
		const g = ctx.createLinearGradient(0, 0, W, H);
		g.addColorStop(0, '#132436');
		g.addColorStop(1, '#0c1a28');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, W, H);
		ctx.strokeStyle = 'rgba(150, 186, 222, 0.14)';
		ctx.lineWidth = 1.5;
		ctx.strokeRect(54, 54, W - 108, H - 108);
		const cx = W / 2, cy = H * 0.44, R = 30;
		ctx.beginPath();
		ctx.moveTo(cx, cy - R);
		ctx.quadraticCurveTo(cx + R * 0.14, cy - R * 0.14, cx + R, cy);
		ctx.quadraticCurveTo(cx + R * 0.14, cy + R * 0.14, cx, cy + R);
		ctx.quadraticCurveTo(cx - R * 0.14, cy + R * 0.14, cx - R, cy);
		ctx.quadraticCurveTo(cx - R * 0.14, cy - R * 0.14, cx, cy - R);
		ctx.closePath();
		ctx.fillStyle = 'rgba(210, 230, 250, 0.30)';
		ctx.fill();
		ctx.font = '400 18px ui-monospace, Consolas, monospace';
		ctx.fillStyle = 'rgba(170, 200, 230, 0.28)';
		ctx.textAlign = 'center';
		ctx.letterSpacing = '6px';
		ctx.fillText('LIBER PRIMUS', cx, H * 0.56);
		return new THREE.CanvasTexture(c);
	}

	// 书口：层叠纸页 + 极淡的星图喷绘（对应 CSS .bkcv-edge-right / .bkcv-edge-bottom）
	function pageEdgeTexture() {
		const W = 256, H = 512;
		const { c, ctx } = C(W, H);
		const g = ctx.createLinearGradient(0, 0, 0, H);
		g.addColorStop(0, '#d6e7f5');
		g.addColorStop(0.5, '#b9d2e6');
		g.addColorStop(1, '#8eafc9');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, W, H);
		for (let y = 0; y < H; y += 2) {
			ctx.fillStyle = y % 4 ? 'rgba(30, 58, 84, 0.13)' : 'rgba(255, 255, 255, 0.16)';
			ctx.fillRect(0, y, W, 1);
		}
		for (let i = 0; i < 46; i++) {
			ctx.fillStyle = `rgba(30, 62, 92, ${(0.08 + Math.random() * 0.12).toFixed(2)})`;
			ctx.beginPath();
			ctx.arc(Math.random() * W, Math.random() * H, Math.random() * 1.2 + 0.4, 0, Math.PI * 2);
			ctx.fill();
		}
		return new THREE.CanvasTexture(c);
	}

	// 圆脊：深蓝布面 + 三道起脊凸起带 + 暖金细线（对应 CSS .bkcv-spine）
	function spineTexture() {
		const W = 128, H = 512;
		const { c, ctx } = C(W, H);
		const g = ctx.createLinearGradient(0, 0, W, 0);
		g.addColorStop(0, '#0d2135');
		g.addColorStop(0.38, '#2a5579');
		g.addColorStop(0.62, '#356894');
		g.addColorStop(1, '#122538');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, W, H);
		for (const y of [0.11, 0.49, 0.87]) {
			ctx.fillStyle = 'rgba(6, 18, 32, 0.45)';
			ctx.fillRect(0, H * y - 3, W, 2);
			ctx.fillStyle = 'rgba(232, 217, 138, 0.34)';
			ctx.fillRect(0, H * y, W, 1.5);
		}
		return new THREE.CanvasTexture(c);
	}

	const tex = {
		sky: skyTexture(),
		skyWarm: skyWarmTexture(),
		arch: archTexture(),
		desk: deskTexture(),
		beam: beamTexture(),
		cover: coverTexture(),
		endleaf: endleafTexture(),
		pageEdge: pageEdgeTexture(),
		spine: spineTexture(),
		clouds: [cloudTexture(1), cloudTexture(2), cloudTexture(3)],
	};

	// canvas 纹理默认被当成线性数据，渲染器再转 sRGB 输出 —— 整场会亮一档，
	// 晨光天空被推到近白、深空变成中蓝。贴图本来就是在 sRGB 下画的，标回去。
	for (const t of [
		tex.sky, tex.skyWarm, tex.arch, tex.desk, tex.beam, tex.cover, tex.endleaf,
		tex.pageEdge, tex.spine, ...tex.clouds,
	]) {
		t.colorSpace = THREE.SRGBColorSpace;
	}

	// ---------- 几何 ----------
	const WORLD = new THREE.Group();
	scene.add(WORLD);

	const plane = (map: import('three').Texture, w: number, h: number, opts: {
		z?: number; x?: number; y?: number; opacity?: number;
	} = {}) => {
		const m = new THREE.Mesh(
			new THREE.PlaneGeometry(w, h),
			new THREE.MeshBasicMaterial({
				map, transparent: true, opacity: opts.opacity ?? 1,
				depthWrite: false, side: THREE.DoubleSide,
			}),
		);
		m.position.set(opts.x ?? 0, opts.y ?? 0, opts.z ?? 0);
		WORLD.add(m);
		return m;
	};

	// 背景由远及近：星空 → 拱窗 → 云 → 天光 → 书案
	const skyWarm = plane(tex.skyWarm, 40, 26, { z: -15.9 });
	const skyDeep = plane(tex.sky, 64, 42, { z: -16 });
	const arch = plane(tex.arch, 27, 18, { z: -11, y: 0.6 });
	const cloudA = plane(tex.clouds[0], 15, 5.2, { z: -9.2, x: -6.2, y: 4.0, opacity: 0.9 });
	const cloudB = plane(tex.clouds[1], 13, 4.6, { z: -8.4, x: 6.0, y: 2.2, opacity: 0.7 });
	const cloudC = plane(tex.clouds[2], 16, 5.6, { z: -7.6, x: -4.6, y: -4.2, opacity: 0.55 });
	const beam = plane(tex.beam, 14, 18, { z: -12.2, x: -1.6, y: 1.6, opacity: 0.55 });
	// 书案必须落在封面之后（z < 0）：此前 z: 1.2 比封面更近，透明排序令木纹叠在封面下部
	const desk = plane(tex.desk, 32, 8, { z: -0.5, y: -4.9, opacity: 0.95 });

	// 封面页片：pivot 落在书脊（x=0），合拢时占右半页，翻开绕书脊向左转 176°
	const coverTilt = new THREE.Group();
	coverTilt.rotation.x = 0.087;   // 5°，与 CSS 的 rotateX(5deg) 一致
	coverTilt.rotation.y = -0.122;  // -7°，同上
	WORLD.add(coverTilt);

	const coverPivot = new THREE.Group();
	coverPivot.position.set(0, 0, 0);
	coverTilt.add(coverPivot);

	const halfW = BOOK_W / 2;
	const THICK = 0.18;             // 18px 书壳厚度，与 CSS --bkcv-thick 对齐
	const pageEdgeMat = new THREE.MeshBasicMaterial({
		map: tex.pageEdge, transparent: true, side: THREE.DoubleSide, depthWrite: false,
	});
	const coverFront = new THREE.Mesh(
		new THREE.PlaneGeometry(halfW, BOOK_H),
		new THREE.MeshBasicMaterial({ map: tex.cover, transparent: true, opacity: 1, side: THREE.FrontSide }),
	);
	coverFront.position.set(halfW / 2, 0, THICK / 2);

	const coverBack = new THREE.Mesh(
		new THREE.PlaneGeometry(halfW, BOOK_H),
		new THREE.MeshBasicMaterial({ map: tex.endleaf, transparent: true, opacity: 1, side: THREE.FrontSide }),
	);
	coverBack.position.set(halfW / 2, 0, -THICK / 2);
	coverBack.rotation.y = Math.PI;

	// 右书口与下书口：层叠纸页，让封面成为有厚度的实体书而非薄片
	const edgeRight = new THREE.Mesh(new THREE.PlaneGeometry(THICK, BOOK_H), pageEdgeMat);
	edgeRight.position.set(halfW, 0, 0);
	edgeRight.rotation.y = Math.PI / 2;

	const edgeBottom = new THREE.Mesh(new THREE.PlaneGeometry(halfW, THICK), pageEdgeMat);
	edgeBottom.position.set(halfW / 2, -BOOK_H / 2, 0);
	edgeBottom.rotation.x = Math.PI / 2;

	// 合拢态只有右半封面（书脊对齐摊开书的中缝），左半不补封底。
	// 右半目录始终由同一份 CSS DOM 渲染，随封面翻起用 clip-path 逐帧揭开，
	// 不再绘制第二份 3D 目录纹理 —— 全程单源，零交接、零重排、零闪烁。
	const coverCase = new THREE.Group();
	coverTilt.add(coverCase);

	// 圆脊：朝前（+z）的半圆柱，固定在中缝（封面绕它翻动），与 CSS .bkcv-spine 同源
	const spine = new THREE.Mesh(
		new THREE.CylinderGeometry(THICK / 2, THICK / 2, BOOK_H, 16, 1, true, -Math.PI / 2, Math.PI),
		new THREE.MeshBasicMaterial({ map: tex.spine, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
	);
	spine.renderOrder = 3;
	coverCase.add(spine);

	// 固定绘制序：翻动封面(2) → 中缝圆脊(3)，避免透明排序逐帧翻转
	coverFront.renderOrder = coverBack.renderOrder = edgeRight.renderOrder = edgeBottom.renderOrder = 2;
	coverPivot.add(coverFront, coverBack, edgeRight, edgeBottom);

	// 星尘与星云（翻开后才浮起）
	const dustGroup = new THREE.Group();
	dustGroup.visible = false;
	WORLD.add(dustGroup);

	const dusts: { pts: import('three').Points; base: number; phase: number; spin: number }[] = [];
	const dustLayer = (count: number, spreadX: number, spreadY: number, depth: number,
		size: number, opacity: number, color: number, phase: number, spin: number) => {
		const pos = new Float32Array(count * 3);
		for (let i = 0; i < count; i++) {
			pos[i * 3] = (Math.random() - 0.5) * spreadX;
			pos[i * 3 + 1] = (Math.random() - 0.5) * spreadY;
			pos[i * 3 + 2] = depth + (Math.random() - 0.5) * 5;
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		const mat = new THREE.PointsMaterial({
			size, color, transparent: true, opacity,
			depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
		});
		const pts = new THREE.Points(geo, mat);
		dustGroup.add(pts);
		dusts.push({ pts, base: opacity, phase, spin });
	};
	// 三层星尘按波长分色：近层月白、中层电离蓝、远层尘埃琥珀
	dustLayer(900, 26, 16, -1.0, 0.032, 0.82, 0xe2f4f5, 0, 0.0048);
	dustLayer(680, 22, 14, -4.0, 0.046, 0.46, 0x8ab8e0, 1.7, -0.0032);
	dustLayer(460, 17, 11, -8.0, 0.066, 0.24, 0xe09a52, 3.1, 0.0020);

	// 星云：冷 / 暖两套柔光贴图，把点连成面。分置对角形成斜向星云带，
	// 避免三团同色蓝雾均匀铺满、退化为旧天文馆壁纸。
	const makeNebulaTex = (core: string, mid: string, edge: string) => {
		const s256 = 256;
		const c = document.createElement('canvas');
		c.width = c.height = s256;
		const g2 = c.getContext('2d')!;
		const rg = g2.createRadialGradient(s256 / 2, s256 / 2, 0, s256 / 2, s256 / 2, s256 / 2);
		rg.addColorStop(0, core);
		rg.addColorStop(0.40, mid);
		rg.addColorStop(1, edge);
		g2.fillStyle = rg;
		g2.fillRect(0, 0, s256, s256);
		return new THREE.CanvasTexture(c);
	};
	const nebulaCold = makeNebulaTex(
		'rgba(79, 127, 196, 0.48)', 'rgba(111, 179, 184, 0.16)', 'rgba(40, 60, 130, 0)',
	);
	const nebulaWarm = makeNebulaTex(
		'rgba(242, 192, 106, 0.58)', 'rgba(224, 154, 82, 0.16)', 'rgba(90, 40, 30, 0)',
	);

	const nebulas: (import('three').Sprite & { userData: { base: number; phase: number; spin: number } })[] = [];
	const addNebula = (map: import('three').Texture, x: number, y: number, z: number,
		scale: number, opacity: number, spin: number, phase: number, tint: number) => {
		const mat = new THREE.SpriteMaterial({
			map, transparent: true, opacity,
			depthWrite: false, blending: THREE.AdditiveBlending, color: tint,
		});
		const sp = new THREE.Sprite(mat) as typeof nebulas[number];
		sp.position.set(x, y, z);
		sp.scale.setScalar(scale);
		sp.userData = { base: opacity, phase, spin };
		dustGroup.add(sp);
		nebulas.push(sp);
	};
	addNebula(nebulaCold, -3.4, 1.9, -5.5, 15, 0.50, 0.0009, 0.0, 0xe8f4f8);
	addNebula(nebulaWarm, 4.4, -2.2, -7.0, 11, 0.36, -0.0007, 2.2, 0xfff0dc);
	addNebula(nebulaCold, 0.4, 0.6, -9.5, 25, 0.24, 0.0005, 4.0, 0xdce8f5);


	// ---------- 状态 ----------
	let coverTarget = 0;
	let coverShown = true;
	let camMix = 0;
	let camTarget = 0;
	let running = false;
	let raf = 0;
	let px = 0, py = 0, tx = 0, ty = 0;

	const clock = new THREE.Clock();

	// 相机距离按视口算，让 3D 书始终比 DOM 书页小 2%：
	// 封面翻到右半页时必须落在纸页之内，否则 3D 布面会从页边露出来（窄屏最明显）。
	// DOM 书页的尺寸规则见 global.css 的 .bk-spread：宽 min(1120px, 90vw)、高 min(73vh, 660px)。
	let fitZ = CAM_DESK.z;
	const V_TAN = Math.tan((CAM_DESK.fov * Math.PI) / 180 / 2);

	function resize(): void {
		const w = canvas.clientWidth || window.innerWidth;
		const h = canvas.clientHeight || window.innerHeight;
		if (!w || !h) return;
		renderer.setSize(w, h, false);
		camera.aspect = w / h;
		camera.updateProjectionMatrix();

		const pageW = Math.min(1120, w * 0.9) * 0.98;
		const pageH = Math.min(h * 0.73, 660) * 0.98;
		const dW = BOOK_W / (pageW / w) / (2 * V_TAN * camera.aspect);
		const dH = BOOK_H / (pageH / h) / (2 * V_TAN);
		fitZ = Math.max(12, dW, dH);
	}

	function applyCamera(): void {
		const m = camMix;
		camera.position.z = fitZ + (CAM_STARS.z - fitZ) * m;
		camera.position.y = CAM_DESK.y + (CAM_STARS.y - CAM_DESK.y) * m;
		camera.fov = CAM_DESK.fov + (CAM_STARS.fov - CAM_DESK.fov) * m;
		camera.updateProjectionMatrix();
		camera.lookAt(
			px * 0.6,
			CAM_DESK.lookY + (CAM_STARS.lookY - CAM_DESK.lookY) * m - py * 0.4,
			CAM_DESK.lookZ + (CAM_STARS.lookZ - CAM_DESK.lookZ) * m,
		);
		camera.position.x = px;
	}

	function frame(): void {
		raf = requestAnimationFrame(frame);
		const t = clock.getElapsedTime();

		// 封面角度：由时间轴写入目标，这里线性跟随（时间轴本身已有缓动）
		coverPivot.rotation.y = coverTarget * (Math.PI / 180);
		coverPivot.visible = coverShown;
		coverCase.visible = coverShown;

		// 相机在书桌与星空之间推移
		camMix += (camTarget - camMix) * 0.055;
		if (Math.abs(camTarget - camMix) < 0.0004) camMix = camTarget;
		applyCamera();

		// 背景随推进渐隐（进入星空后不再需要窗与桌）
		const bgFade = Math.max(0, 1 - camMix * 1.35);
		arch.material.opacity = 0.9 * bgFade;
		cloudA.material.opacity = 0.9 * bgFade;
		cloudB.material.opacity = 0.7 * bgFade;
		cloudC.material.opacity = 0.55 * bgFade;
		desk.material.opacity = 0.95 * bgFade;
		// 同一个天空的两个时刻：晨光 → 深空，随相机推近交叉
		(skyWarm.material as import('three').MeshBasicMaterial).opacity = 1 - camMix;
		(skyDeep.material as import('three').MeshBasicMaterial).opacity = camMix;
		skyWarm.position.z = -15.9 - camMix * 4;
		skyDeep.position.z = -16 - camMix * 4;

		// 星野：随推进浮起并呼吸
		const starAlpha = Math.min(1, Math.max(0, (camMix - 0.12) / 0.55));
		dustGroup.visible = starAlpha > 0.01;
		if (dustGroup.visible) {
			dustGroup.scale.setScalar(1 + Math.sin(t * 0.24) * 0.022);
			for (const d of dusts) {
				const m = d.pts.material as import('three').PointsMaterial;
				m.opacity = d.base * starAlpha * (0.78 + Math.sin(t * 0.24 + d.phase) * 0.22);
				d.pts.rotation.z = d.spin * t;
			}
			for (const n of nebulas) {
				n.rotation.z = n.userData.spin * t;
				(n.material as import('three').SpriteMaterial).opacity =
					n.userData.base * starAlpha * (0.8 + Math.sin(t * 0.19 + n.userData.phase) * 0.2);
			}
		}

		// 云与天光轻微漂移，避免整幅背景像一张贴图
		cloudA.position.x = -6.2 + Math.sin(t * 0.031) * 0.5;
		cloudB.position.x = 6.0 + Math.sin(t * 0.023 + 2) * 0.42;
		cloudC.position.x = -4.6 + Math.sin(t * 0.017 + 4) * 0.6;
		beam.material.opacity = 0.55 * bgFade * (0.9 + Math.sin(t * 0.21) * 0.1);

		renderer.render(scene, camera);
	}

	function start(): void {
		if (raf) return;
		resize();
		clock.start();
		if (reduce) { applyCamera(); renderer.render(scene, camera); return; }
		window.addEventListener('pointermove', onMove, { passive: true });
		frame();
	}

	function onMove(e: PointerEvent): void {
		tx = (e.clientX / window.innerWidth - 0.5) * 0.9;
		ty = (e.clientY / window.innerHeight - 0.5) * 0.6;
		tx = tx; // 视差量很小，直接跟随即可
		px += (tx - px) * 0.35;
		py += (ty - py) * 0.35;
	}

	window.addEventListener('resize', resize, { passive: true });
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
		else if (!raf) start();
	});

	start();
	// 打标后 CSS 拼的观景台与封面整体退场，canvas 淡入接管
	document.body.classList.add('book-3d');

	api = {
		setCover(angleDeg, visible) {
			coverTarget = angleDeg;
			coverShown = visible;
			const saved = coverPivot.rotation.y;
			coverPivot.rotation.y = angleDeg * (Math.PI / 180);
			coverFront.updateWorldMatrix(true, false);
			camera.updateMatrixWorld();
			// coverFront.matrixWorld 已含 position.x = halfW/2，故自由缘取局部 +halfW/2
			const edge = new THREE.Vector3(halfW / 2, 0, THICK / 2)
				.applyMatrix4(coverFront.matrixWorld)
				.project(camera);
			coverPivot.rotation.y = saved;
			if (reduce) {
				coverPivot.rotation.y = angleDeg * (Math.PI / 180);
				coverPivot.visible = visible;
				coverCase.visible = visible;
				renderer.render(scene, camera);
			}
			return (edge.x + 1) * 0.5 * renderer.domElement.clientWidth;
		},
		setView(view, instant = false) {
			camTarget = view === 'stars' ? 1 : 0;
			// 进星空时封面退场（否则 -176° 翻到右半页会挡住星图）；回目录时重新出现
			coverShown = view !== 'stars';
			if (instant || reduce) {
				camMix = camTarget;
				applyCamera();
				renderer.render(scene, camera);
			}
		},
		reset() {
			coverTarget = 0;
			coverShown = true;
			camTarget = 0;
			camMix = 0;
			applyCamera();
		},
	};
	return api;
}
