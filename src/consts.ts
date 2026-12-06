// 站点全局信息 —— 在这里修改成你自己的
import { url } from './utils/paths';
// 其他文件通过 `import { ... } from '../consts'` 使用这些值

export const SITE_TITLE = '星野图志';
export const SITE_DESCRIPTION = '关于 AI、技术与写作的长期笔记。一本会翻页的书，一片会呼吸的星野。';

// 页脚署名与封面「著」者
export const AUTHOR = '阿诚';

// 社交链接（不需要的可以删掉，或改成你自己的）
export const SOCIAL_LINKS = [
	{ label: 'RSS', href: url('/rss.xml') },
];
