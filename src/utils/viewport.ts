// 断点的唯一来源。
// CSS 侧的 @media (max-width: 680px)（global.css / book-cover.css）与此处必须同步：
// 680 以下走「卡片版」（序言卡 + 目录卡、不加载 three、星图铺满视口），
// 681 以上一律是「摊开的书」——包括 iPad 竖屏（768）与横屏（1024）。
export const PHONE_MAX = 680;
export const PHONE_MQ = `(max-width: ${PHONE_MAX}px)`;

export function isPhone(): boolean {
	return typeof window !== 'undefined' && window.matchMedia(PHONE_MQ).matches;
}
