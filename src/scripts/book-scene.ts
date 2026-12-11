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

import { isPhone } from '../utils/viewport';

type Vec3 = [number, number, number];
export type BookSceneAPI = {
	setCover: (angleDeg: number, visible: boolean) => void;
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

	// 深空：中心偏亮的星云底，四周压暗（压在场景最里层）
	function skyTexture() {
		const { c, ctx } = C(1024, 640);
		const g = ctx.createRadialGradient(512, 300, 20, 512, 300, 620);
		g.addColorStop(0, '#12324c');
		g.addColorStop(0.38, '#0a1e2f');
		g.addColorStop(0.72, '#061320');
		g.addColorStop(1, '#02080e');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, 1024, 640);
		// 星点：小、密、亮度分层
		for (let i = 0; i < 520; i++) {
			const x = Math.random() * 1024, y = Math.random() * 640;
			const r = Math.random() < 0.86 ? Math.random() * 0.9 + 0.35 : Math.random() * 1.7 + 1;
			const a = 0.25 + Math.random() * 0.65;
			ctx.fillStyle = `rgba(${224 + Math.random() * 30}, ${238}, ${255}, ${a.toFixed(2)})`;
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

	// 封面：布面 + 烫印 + 徽记。竖排书名用逐字落笔，避免依赖中文字体度量。
	function coverTexture() {
		const W = 1024, H = 1208;
		const { c, ctx } = C(W, H);

		// 布面底色：中心略亮，四周压深
		const g = ctx.createLinearGradient(0, 0, W, H);
		g.addColorStop(0, '#24405c');
		g.addColorStop(0.45, '#1b3450');
		g.addColorStop(1, '#122538');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, W, H);

		// 织物噪点：用稀疏小点铺，不要逐像素遍历 150 万像素 ——
		// 在软件渲染（无头 / 无独显）下 getImageData 全图循环会直接卡死。
		for (let i = 0; i < 2600; i++) {
			ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.048)' : 'rgba(0,0,0,0.05)';
			ctx.fillRect(Math.random() * W, Math.random() * H, 1.7, 1.7);
		}

		// 中缝侧压暗（书脊方向）
		const spine = ctx.createLinearGradient(0, 0, W * 0.12, 0);
		spine.addColorStop(0, 'rgba(4, 12, 22, 0.55)');
		spine.addColorStop(1, 'rgba(4, 12, 22, 0)');
		ctx.fillStyle = spine;
		ctx.fillRect(0, 0, W * 0.12, H);

		// 烫印细框
		ctx.strokeStyle = 'rgba(206, 228, 250, 0.26)';
		ctx.lineWidth = 2.5;
		ctx.strokeRect(62, 62, W - 124, H - 124);
		ctx.strokeStyle = 'rgba(206, 228, 250, 0.12)';
		ctx.lineWidth = 1.2;
		ctx.strokeRect(78, 78, W - 156, H - 156);

		// 四芒星徽记
		const cx = W / 2, cy = H * 0.30, R = 46;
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
		star(R * 1.9, 0.10, 'rgba(206, 228, 250, 0.10)');
		star(R, 0.14, 'rgba(232, 242, 252, 0.72)');

		// 竖排书名
		ctx.fillStyle = 'rgba(226, 239, 252, 0.86)';
		ctx.font = '600 74px "Songti SC", "SimSun", serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		'星野图志'.split('').forEach((ch, i) => {
			ctx.fillText(ch, cx, H * 0.46 + i * 96);
		});

		// 下部小字
		ctx.font = '400 22px ui-monospace, Consolas, monospace';
		ctx.fillStyle = 'rgba(186, 212, 238, 0.5)';
		ctx.letterSpacing = '8px';
		ctx.fillText('EX LIBRIS · LIBER PRIMUS', cx, H * 0.80);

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

	const tex = {
		sky: skyTexture(),
		skyWarm: skyWarmTexture(),
		arch: archTexture(),
		desk: deskTexture(),
		beam: beamTexture(),
		cover: coverTexture(),
		endleaf: endleafTexture(),
		clouds: [cloudTexture(1), cloudTexture(2), cloudTexture(3)],
	};

	// canvas 纹理默认被当成线性数据，渲染器再转 sRGB 输出 —— 整场会亮一档，
	// 晨光天空被推到近白、深空变成中蓝。贴图本来就是在 sRGB 下画的，标回去。
	for (const t of [
		tex.sky, tex.skyWarm, tex.arch, tex.desk, tex.beam, tex.cover, tex.endleaf,
		...tex.clouds,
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
	const desk = plane(tex.desk, 30, 8, { z: 1.2, y: -5.0, opacity: 0.95 });

	// 封面页片：pivot 落在书脊（x=0），合拢时占右半页，翻开绕书脊向左转 176°
	const coverTilt = new THREE.Group();
	coverTilt.rotation.x = 0.087;   // 5°，与 CSS 的 rotateX(5deg) 一致
	coverTilt.rotation.y = -0.122;  // -7°，同上
	WORLD.add(coverTilt);

	const coverPivot = new THREE.Group();
	coverPivot.position.set(0, 0, 0);
	coverTilt.add(coverPivot);

	const halfW = BOOK_W / 2;
	const coverFront = new THREE.Mesh(
		new THREE.PlaneGeometry(halfW, BOOK_H),
		new THREE.MeshBasicMaterial({ map: tex.cover, transparent: true, opacity: 1, side: THREE.FrontSide }),
	);
	coverFront.position.set(halfW / 2, 0, 0.004);

	const coverBack = new THREE.Mesh(
		new THREE.PlaneGeometry(halfW, BOOK_H),
		new THREE.MeshBasicMaterial({ map: tex.endleaf, transparent: true, opacity: 1, side: THREE.FrontSide }),
	);
	coverBack.position.set(halfW / 2, 0, -0.004);
	coverBack.rotation.y = Math.PI;

	coverPivot.add(coverFront, coverBack);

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
	dustLayer(900, 26, 16, -1.0, 0.032, 0.85, 0xfff7d8, 0, 0.0048);
	dustLayer(680, 22, 14, -4.0, 0.046, 0.5, 0xcfe4ff, 1.7, -0.0032);
	dustLayer(460, 17, 11, -8.0, 0.066, 0.3, 0x9fc4e8, 3.1, 0.0020);

	// 星云：三团柔光贴图，给星野厚度与远近。合并进本场景时曾漏掉这一层，
	// 只剩星点时画面像屏幕脏了 —— 星野需要「雾」把点连成面。
	const nebulaTex = (() => {
		const s256 = 256;
		const c = document.createElement('canvas');
		c.width = c.height = s256;
		const g2 = c.getContext('2d')!;
		const rg = g2.createRadialGradient(s256 / 2, s256 / 2, 0, s256 / 2, s256 / 2, s256 / 2);
		rg.addColorStop(0, 'rgba(190, 220, 255, 0.58)');
		rg.addColorStop(0.40, 'rgba(96, 150, 215, 0.20)');
		rg.addColorStop(1, 'rgba(40, 80, 140, 0)');
		g2.fillStyle = rg;
		g2.fillRect(0, 0, s256, s256);
		return new THREE.CanvasTexture(c);
	})();

	const nebulas: (import('three').Sprite & { userData: { base: number; phase: number; spin: number } })[] = [];
	const addNebula = (x: number, y: number, z: number, scale: number, opacity: number, spin: number, phase: number) => {
		const mat = new THREE.SpriteMaterial({
			map: nebulaTex, transparent: true, opacity,
			depthWrite: false, blending: THREE.AdditiveBlending, color: 0x9ec8f0,
		});
		const sp = new THREE.Sprite(mat) as typeof nebulas[number];
		sp.position.set(x, y, z);
		sp.scale.setScalar(scale);
		sp.userData = { base: opacity, phase, spin };
		dustGroup.add(sp);
		nebulas.push(sp);
	};
	addNebula(-3.4, 1.9, -5.5, 15, 0.50, 0.0009, 0.0);
	addNebula(3.8, -1.6, -7.0, 19, 0.38, -0.0007, 2.2);
	addNebula(0.4, 0.6, -9.5, 25, 0.26, 0.0005, 4.0);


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
			if (reduce) { coverPivot.rotation.y = angleDeg * (Math.PI / 180); coverPivot.visible = visible; renderer.render(scene, camera); }
		},
		setView(view, instant = false) {
			camTarget = view === 'stars' ? 1 : 0;
			// 进星空时封面退场（否则 -176° 翻到右半页会挡住星图）；回目录时重新出现
			coverShown = view !== 'stars';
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
