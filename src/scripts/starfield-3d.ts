// 书内星野：three.js 渲染的「会呼吸的深空」。
//
// 职责边界：只画星尘与星云，不接管任何交互。文章星仍是 DOM 里的真实 <a>
// （可点、可键盘、读屏可读），3D 只负责让它们「散成一片」。
//
// 启动条件：仅在翻开这一页之后。three 懒加载，WebGL 不可用 / 加载失败 /
// 减少动效偏好时静默降级 —— 星野退化为纯 DOM 星点，视觉少一层，不影响使用。

type StarfieldHandle = {
	start: () => void;
	stop: () => void;
};

let pending: Promise<StarfieldHandle | null> | null = null;

export function getStarfield(): Promise<StarfieldHandle | null> {
	if (!pending) pending = create();
	return pending;
}

// 关闭时用这个：只在这一层已经建过的情况下停它。
// 不能调 getStarfield() —— 那会在目录态就把 725KB 的 three 拉下来。
export function stopStarfield(): void {
	pending?.then((s) => s?.stop());
}

async function create(): Promise<StarfieldHandle | null> {
	const canvas = document.querySelector<HTMLCanvasElement>('[data-stars3d]');
	if (!canvas) return null;

	const THREE = await import('three').catch(() => null);
	if (!THREE) return null;

	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	let renderer: import('three').WebGLRenderer;
	try {
		renderer = new THREE.WebGLRenderer({
			canvas,
			alpha: true,
			antialias: true,
			powerPreference: 'high-performance',
		});
	} catch {
		return null; // 无 WebGL：交给 DOM 星点
	}
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
	renderer.outputColorSpace = THREE.SRGBColorSpace;

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
	camera.position.set(0, 0, 14);

	const world = new THREE.Group();
	scene.add(world);

	// ---- 星尘三层：同屏不同深度，近层大而暖、远层细而冷 ----
	// 近层带星团（cluster>0 时部分点向簇心聚拢），远层均匀铺底 ——
	// 均匀噪点像屏幕脏了，有聚散才像星野。
	type Dust = { pts: import('three').Points; base: number; phase: number; spin: number };
	const dusts: Dust[] = [];

	function dustLayer(
		count: number, spreadX: number, spreadY: number, depth: number,
		size: number, opacity: number, color: number, phase: number, spin: number,
		clusters = 0,
	) {
		const centers: [number, number][] = [];
		for (let k = 0; k < clusters; k++) {
			centers.push([(Math.random() - 0.5) * spreadX * 0.72, (Math.random() - 0.5) * spreadY * 0.72]);
		}

		const pos = new Float32Array(count * 3);
		for (let i = 0; i < count; i++) {
			let x: number;
			let y: number;
			if (clusters && i % 10 < 6) {
				const c = centers[i % centers.length];
				const r = Math.pow(Math.random(), 2) * 3.4; // 平方分布：越近簇心越密
				const a = Math.random() * Math.PI * 2;
				x = c[0] + Math.cos(a) * r;
				y = c[1] + Math.sin(a) * r;
			} else {
				x = (Math.random() - 0.5) * spreadX;
				y = (Math.random() - 0.5) * spreadY;
			}
			pos[i * 3] = x;
			pos[i * 3 + 1] = y;
			pos[i * 3 + 2] = depth + (Math.random() - 0.5) * 5;
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		const mat = new THREE.PointsMaterial({
			size, color, transparent: true, opacity,
			depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
		});
		const pts = new THREE.Points(geo, mat);
		world.add(pts);
		dusts.push({ pts, base: opacity, phase, spin });
	}

	dustLayer(880, 26, 16, 2.0, 0.048, 0.92, 0xfff7d8, 0.0, 0.0050, 3);   // 近：奶油暖白，三团
	dustLayer(680, 22, 14, -2.0, 0.070, 0.55, 0xcfe4ff, 1.7, -0.0034, 4); // 中：天蓝，四团
	dustLayer(460, 17, 11, -6.0, 0.105, 0.32, 0x9fc4e8, 3.1, 0.0021);     // 远：钢蓝，均匀铺底

	// ---- 星云三团：柔光贴图，缓慢自转 + 呼吸，给星野「有厚度」的底 ----
	function glowTexture(): import('three').CanvasTexture | null {
		const s = 256;
		const c = document.createElement('canvas');
		c.width = c.height = s;
		const ctx = c.getContext('2d');
		if (!ctx) return null;
		const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
		g.addColorStop(0, 'rgba(198,224,255,0.60)');
		g.addColorStop(0.40, 'rgba(96,150,215,0.22)');
		g.addColorStop(1, 'rgba(40,80,140,0)');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, s, s);
		return new THREE.CanvasTexture(c);
	}

	const tex = glowTexture();
	type Nebula = import('three').Sprite & { userData: { base: number; phase: number; spin: number } };
	const nebulae: Nebula[] = [];

	if (tex) {
		const make = (x: number, y: number, z: number, scale: number, opacity: number, spin: number, phase: number) => {
			const mat = new THREE.SpriteMaterial({
				map: tex, transparent: true, opacity,
				depthWrite: false, blending: THREE.AdditiveBlending, color: 0x9ec8f0,
			});
			const sp = new THREE.Sprite(mat) as Nebula;
			sp.position.set(x, y, z);
			sp.scale.setScalar(scale);
			sp.userData = { base: opacity, phase, spin };
			world.add(sp);
			nebulae.push(sp);
		};
		make(-3.4, 1.9, -5.5, 16, 0.58, 0.0009, 0.0);
		make(3.8, -1.6, -7.0, 20, 0.42, -0.0007, 2.2);
		make(0.4, 0.6, -9.5, 26, 0.30, 0.0005, 4.0);
	}

	// ---- 自适应 ----
	function resize(): void {
		const w = canvas.clientWidth || window.innerWidth;
		const h = canvas.clientHeight || window.innerHeight;
		if (!w || !h) return;
		renderer.setSize(w, h, false);
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
	}

	// ---- 动画：一次呼吸 ≈ 26 秒，各层相位错开，不同频跳动 ----
	const clock = new THREE.Clock();
	let raf = 0;
	let wanted = false;
	let px = 0, py = 0, tx = 0, ty = 0;

	function renderOnce(): void {
		renderer.render(scene, camera);
	}

	function frame(): void {
		raf = requestAnimationFrame(frame);
		const t = clock.getElapsedTime();

		// 呼吸：整片星野缓慢胀缩 + 轻微前后推移，各层相位错开，不同频跳动
		const breath = Math.sin(t * 0.24);
		world.scale.setScalar(1 + breath * 0.022);
		world.position.z = breath * 0.35;
		for (const d of dusts) {
			const m = d.pts.material as import('three').PointsMaterial;
			m.opacity = d.base * (0.78 + Math.sin(t * 0.24 + d.phase) * 0.22);
			d.pts.rotation.z = d.spin * t;
		}
		for (const n of nebulae) {
			n.rotation.z = n.userData.spin * t;
			(n.material as import('three').SpriteMaterial).opacity =
				n.userData.base * (0.78 + Math.sin(t * 0.19 + n.userData.phase) * 0.22);
		}

		// 视差：鼠标牵动相机，近层位移更明显
		px += (tx - px) * 0.045;
		py += (ty - py) * 0.045;
		camera.position.x = px;
		camera.position.y = -py;
		camera.lookAt(0, 0, 0);

		renderer.render(scene, camera);
	}

	function onPointerMove(e: PointerEvent): void {
		tx = (e.clientX / window.innerWidth - 0.5) * 0.85;
		ty = (e.clientY / window.innerHeight - 0.5) * 0.55;
	}

	function start(): void {
		wanted = true;
		resize();
		if (reduce) {
			if (raf) { cancelAnimationFrame(raf); raf = 0; }
			renderOnce();
			return;
		}
		if (raf) return;
		clock.start();
		window.addEventListener('pointermove', onPointerMove, { passive: true });
		frame();
	}

	function stop(): void {
		wanted = false;
		if (raf) { cancelAnimationFrame(raf); raf = 0; }
		window.removeEventListener('pointermove', onPointerMove);
	}

	window.addEventListener('resize', resize, { passive: true });
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) {
			if (raf) { cancelAnimationFrame(raf); raf = 0; }
		} else if (wanted) {
			start();
		}
	});

	return { start, stop };
}
