// 文章页阅读燃料表：把阅读进度映射成一条会填充的燃料槽。
// 只做增强；脚本不可用时燃料条停在 0%，正文阅读不受影响。

export function initReadingFuel(): void {
	const fill = document.getElementById('fuel-fill');
	const label = document.getElementById('fuel-percent');
	const article = document.querySelector('article');
	if (!fill || !label || !article) return;

	const update = () => {
		const rect = article.getBoundingClientRect();
		const scrollable = rect.height - window.innerHeight * 0.6;
		const passed = -rect.top + window.innerHeight * 0.4;
		const ratio = scrollable > 0 ? Math.min(1, Math.max(0, passed / scrollable)) : 1;
		const percent = Math.round(ratio * 100);
		fill.style.width = `${percent}%`;
		label.textContent = `${percent}%`;
	};
	window.addEventListener('scroll', update, { passive: true });
	window.addEventListener('resize', update, { passive: true });
	update();
}
