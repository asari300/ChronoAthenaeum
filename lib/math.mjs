// 数式。KaTeX で MathML に変え、ブラウザの機能だけで表示する（CSS やフォントの配信が要らない）。
import katex from 'katex';

export const mathml = (tex, display = false) =>
	katex.renderToString(tex, { output: 'mathml', displayMode: display, throwOnError: true, strict: 'ignore' });

/** Markdown の $…$ と $$…$$ を MathML にする satteri のプラグイン。 */
export const mathPlugin = {
	name: 'chrono-math',
	inlineMath(node, ctx) {
		ctx.replaceNode(node, { type: 'html', value: `<span class="not-content">${mathml(node.value)}</span>` });
	},
	math(node, ctx) {
		ctx.replaceNode(node, { type: 'html', value: `<div class="cs-math not-content">${mathml(node.value, true)}</div>` });
	},
};

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * 学習カードの短い文を HTML にする。使えるのは $数式$、`コード`、**強調**、改行だけ。
 * target が anki のときは、数式を Anki の MathJax 記法 \( \) で残す。
 */
export function inline(text, target = 'site') {
	return text
		.split(/(\$[^$\n]+\$|`[^`\n]+`|\*\*[^*\n]+\*\*)/)
		.map((part, i) => {
			if (i % 2 === 0) return escape(part).replace(/\n/g, '<br>');
			if (part.startsWith('$')) {
				const tex = part.slice(1, -1);
				return target === 'anki' ? `\\(${escape(tex)}\\)` : mathml(tex);
			}
			if (part.startsWith('`')) return `<code>${escape(part.slice(1, -1))}</code>`;
			return `<strong>${escape(part.slice(2, -2))}</strong>`;
		})
		.join('');
}
