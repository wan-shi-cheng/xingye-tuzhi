// 404「信号丢失」终端：打字机重放诊断 + 命令行交互。
// 静态 HTML 里已有完整诊断文本与返回链接，脚本只做增强；失败时页面仍可用。

type Line = { text: string; cls?: string };

const BOOT: Line[] = [
	{ text: '$ connect --target=this-page', cls: 't-dim' },
	{ text: '正在解析路径 /the/page/you/asked …' },
	{ text: 'DNS 查询 …… 无记录' },
	{ text: 'TCP 握手 …… 超时' },
	{ text: '✕ 404 · 目标不存在', cls: 't-err' },
	{ text: '✕ SIGNAL LOST · 信号丢失', cls: 't-err' },
	{ text: '这条路径可能从没被写出来，也可能只存在于某个还没落地的想法里。' },
	{ text: '输入 help 查看可用指令，或用下方链接返回。', cls: 't-dim' },
];

const HELP: Line[] = [
	{ text: '可用指令：', cls: 't-ok' },
	{ text: '  help      显示这份帮助' },
	{ text: '  ls        列出可去的路径' },
	{ text: '  cd home   回到首页' },
	{ text: '  cd blog   前往文章列表' },
	{ text: '  ping      测试与本站的连接' },
	{ text: '  retry     重新尝试建立连接' },
	{ text: '  whoami    你是谁' },
	{ text: '  clear     清空屏幕' },
];

function el(tag: string, cls: string, text?: string): HTMLElement {
	const n = document.createElement(tag);
	n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
}

function pushLine(out: HTMLElement, line: Line, screen: HTMLElement): void {
	out.appendChild(el('p', `term-line ${line.cls || ''}`, line.text));
	screen.scrollTop = screen.scrollHeight;
}

function typeLine(out: HTMLElement, line: Line, screen: HTMLElement, speed: number): Promise<void> {
	return new Promise((resolve) => {
		const p = el('p', `term-line ${line.cls || ''}`);
		out.appendChild(p);
		let i = 0;
		const tick = () => {
			p.textContent = line.text.slice(0, ++i);
			screen.scrollTop = screen.scrollHeight;
			if (i < line.text.length) window.setTimeout(tick, speed);
			else resolve();
		};
		tick();
	});
}

function runCommand(cmd: string, out: HTMLElement, screen: HTMLElement): void {
	pushLine(out, { text: `guest@blog:~$ ${cmd}`, cls: 't-echo' }, screen);
	const key = cmd.trim().toLowerCase();

	if (key === '' ) return;
	if (key === 'help' || key === '?') { HELP.forEach((l) => pushLine(out, l, screen)); return; }
	if (key === 'ls') {
		[
			{ text: 'drwxr-xr-x  /            首页' },
			{ text: 'drwxr-xr-x  /blog/       文章列表' },
			{ text: 'drwxr-xr-x  /about/      关于' },
			{ text: '??????????  /this/page   信号丢失', cls: 't-err' },
		].forEach((l) => pushLine(out, l, screen));
		return;
	}
	if (key === 'cd home' || key === 'cd /' || key === 'cd' || key === 'home') {
		pushLine(out, { text: '→ 正在返回首页 …', cls: 't-ok' }, screen);
		window.setTimeout(() => { window.location.href = '/'; }, 320);
		return;
	}
	if (key === 'cd blog' || key === 'cd /blog' || key === 'blog') {
		pushLine(out, { text: '→ 正在前往文章列表 …', cls: 't-ok' }, screen);
		window.setTimeout(() => { window.location.href = '/blog'; }, 320);
		return;
	}
	if (key === 'ping') {
		[
			{ text: 'PING blog (127.0.0.1): 56 data bytes' },
			{ text: 'Request timeout for icmp_seq 0' },
			{ text: 'Request timeout for icmp_seq 1' },
			{ text: 'Request timeout for icmp_seq 2' },
			{ text: '3 packets transmitted, 0 packets received, 100% packet loss', cls: 't-err' },
		].forEach((l) => pushLine(out, l, screen));
		return;
	}
	if (key === 'retry') {
		[
			{ text: '重新握手 …… 尝试 1/3' },
			{ text: '重新握手 …… 尝试 2/3' },
			{ text: '重新握手 …… 尝试 3/3' },
			{ text: '✕ 仍然没有信号。也许该换个方向走。', cls: 't-err' },
			{ text: '试试 cd home，或者点下方的「回到首页」。', cls: 't-dim' },
		].forEach((l) => pushLine(out, l, screen));
		return;
	}
	if (key === 'whoami') {
		[
			{ text: 'guest · 一个恰好走到这里的访客。', cls: 't-ok' },
			{ text: '你正在寻找的东西不在这里，但你有终端可以用。', cls: 't-dim' },
		].forEach((l) => pushLine(out, l, screen));
		return;
	}
	if (key === 'clear') { out.replaceChildren(); return; }
	if (key === 'sudo' || key.startsWith('sudo ')) {
		pushLine(out, { text: '权限不足：这里连信号都没有。', cls: 't-err' }, screen);
		return;
	}
	pushLine(out, { text: `command not found: ${cmd.trim()} — 输入 help 查看可用指令`, cls: 't-err' }, screen);
}

function init(): void {
	const screen = document.getElementById('term-screen');
	const out = document.getElementById('term-output');
	const form = document.getElementById('term-form') as HTMLFormElement | null;
	const input = document.getElementById('term-input') as HTMLInputElement | null;
	if (!screen || !out || !form || !input) return;

	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	let busy = true;

	// 打字机重放：静态诊断文本先清空，再逐字输出；reduced motion 直接铺开
	const replay = async () => {
		if (reduced) {
			BOOT.forEach((l) => pushLine(out, l, screen));
		} else {
			out.replaceChildren();
			for (const line of BOOT) await typeLine(out, line, screen, 12);
		}
		busy = false;
		input.focus({ preventScroll: true });
	};

	form.addEventListener('submit', (e) => {
		e.preventDefault();
		if (busy) return;
		runCommand(input.value, out, screen);
		input.value = '';
		input.focus({ preventScroll: true });
	});

	document.querySelectorAll<HTMLButtonElement>('.quick button').forEach((btn) => {
		btn.addEventListener('click', () => {
			if (busy) return;
			const cmd = btn.dataset.cmd || '';
			input.value = cmd;
			runCommand(cmd, out, screen);
			input.value = '';
			input.focus({ preventScroll: true });
		});
	});

	// 点击终端任意空白处聚焦输入框
	screen.addEventListener('click', () => { if (!busy) input.focus({ preventScroll: true }); });

	void replay();
}

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
	init();
}
