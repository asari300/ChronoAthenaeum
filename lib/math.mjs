// 数式。KaTeX で MathML に変え、ブラウザの機能だけで表示する（CSS やフォントの配信が要らない）。
import katex from 'katex';

export const mathml = (tex, display = false) =>
	katex.renderToString(tex, { output: 'mathml', displayMode: display, throwOnError: true, strict: 'ignore' });

// MathML の式は、ブラウザが途中で折り返さない。長い式が1つあると、スマホではページ全体が画面より広くなる。
// そこで、いちばん外側の + や = の前で式を切り、そこで折り返せるようにする。切っても見た目の間隔はほぼ変わらない。
const BREAK = /^(?:=|\+|-|<|>|\\(?:approx|simeq|sim|equiv|propto|le|leq|ge|geq|lesssim|gtrsim|ll|gg|ne|neq|to|rightarrow|Rightarrow|iff|pm)(?![A-Za-z]))/;
const OPERATOR = /^(?:[=+\-<>*/,;:]|\\(?:approx|simeq|sim|equiv|propto|le|leq|ge|geq|lesssim|gtrsim|ll|gg|ne|neq|to|rightarrow|Rightarrow|iff|in|mid|cdot|times|odot|pm|quad|qquad)(?![A-Za-z]))$/;

/** 折り返してよい所で式を分ける。括弧、分数、\left…\right、絶対値の中では切らない。 */
export function splitTex(tex) {
	const tokens = tex.match(/\\[A-Za-z]+|\\[^A-Za-z]|\s+|[^\\\s]/g) ?? [];
	const parts = [''];
	let depth = 0;
	let bars = 0;
	let last = ''; // 直前の、空白ではない文字。演算子の直後の - は符号なので切らない
	tokens.forEach((t, i) => {
		const sized = /^\\(?:left|right|[bB]igg?[lrm]?)$/.test(last);
		if (/^[({[]$/.test(t) || ['\\{', '\\left', '\\begin', '\\lVert', '\\lvert', '\\langle', '\\lfloor', '\\lceil'].includes(t)) depth++;
		else if (/^[)}\]]$/.test(t) || ['\\}', '\\right', '\\end', '\\rVert', '\\rvert', '\\rangle', '\\rfloor', '\\rceil'].includes(t)) depth--;
		else if ((t === '|' || t === '\\|') && !sized) bars++;
		const loose = depth === 0 && bars % 2 === 0;
		if (loose && BREAK.test(t) && last && !OPERATOR.test(last) && !/^[\^_]$/.test(last) && !/^\\[a-zA-Z]*(?:frac|bar|hat|vec|dot|tilde)$/.test(last)) parts.push('');
		parts[parts.length - 1] += t;
		// 「,\quad」の後ろも、式の切れ目
		if (loose && /^\\q?quad$/.test(t) && i < tokens.length - 1) parts.push('');
		if (t.trim()) last = t;
	});
	return depth === 0 && bars % 2 === 0 ? parts.filter((p) => p.trim()) : [tex];
}

/** 先頭が演算子の切れ端は、ブラウザが後ろの間隔を入れない。間隔を書き足し、前の間隔は切れ端の間の空白（行末では消える）に任せる。 */
const infix = (html, tex) =>
	BREAK.test(tex.trim())
		? html.replace(/<mo\b([^>]*)>([^<]*)<\/mo>/, (_, attrs, op) => `<mo${attrs.replace(/ [lr]space="[^"]*"/g, '')} form="infix" lspace="0" rspace="0">${op}</mo><mspace width="0.25em"></mspace>`)
		: html;

/** 文の中の式。1つの切れ端がスマホの幅を超えそうなら、その中だけを横に動かせるようにする。 */
export function inlineMath(tex) {
	const whole = mathml(tex);
	let parts = [whole];
	if (width(whole) > SPLIT) {
		try {
			parts = splitTex(tex).map((p, i) => (i ? infix(mathml(p), p) : mathml(p)));
		} catch {
			// 切り方が合わない式は、そのまま出す
		}
	}
	return parts
		.map((html, i) => (i ? (html.includes('form="infix"') ? ' ' : '<wbr>') : '') + (width(html) > WIDE ? `<span class="cs-wide">${html}</span>` : html))
		.join('');
}
/** これより長い式だけを切る */
const SPLIT = 16;
/** これより長い切れ端は、スマホの幅を超えるかもしれない */
const WIDE = 30;
/** だいたいの幅。全角は2文字と数える。 */
const width = (html) => [...html.replace(/<annotation[\s\S]*?<\/annotation>/g, '').replace(/<[^>]+>/g, '').replace(/&[^;]+;/g, 'x')].reduce((n, c) => n + (c > '\u2e7f' ? 2 : 1), 0);

/** Markdown の $…$ と $$…$$ を MathML にする satteri のプラグイン。 */
export const mathPlugin = {
	name: 'chrono-math',
	inlineMath(node, ctx) {
		ctx.replaceNode(node, { type: 'html', value: `<span class="not-content">${inlineMath(node.value)}</span>` });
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
				return target === 'anki' ? `\\(${escape(tex)}\\)` : inlineMath(tex);
			}
			if (part.startsWith('`')) return `<code>${escape(part.slice(1, -1))}</code>`;
			return `<strong>${escape(part.slice(2, -2))}</strong>`;
		})
		.join('');
}
