// 本文から言葉を取り出す。日本語は単語の間に空白が無いので、組み立てるときに形態素解析で分けておく。
// 結果は非公開のサイトの中にだけ置かれ、ブラウザの marimo ノートブックが読む。
import { createRequire } from 'node:module';
import path from 'node:path';
import kuromoji from 'kuromoji';

const STOP = new Set(
	'こと もの ため よう とき ところ それ これ そこ ここ どれ なに 場合 今回 以上 以下 以前 以降 前後 自分 確認 未確認 必要 可能 可能性 利用 使用 対象 結果 内容 説明 発表 公開 開発元 数値 注意 理由 方法 部分 全体 一部 最初 最後 今後 現在 時点 予定 変更 追加 対応 比較 影響 意味 関係 問題 状態 種類 複数 今日 初回 次回 本文 原文 出典 要旨 論文 モデル 版 件 年 月 日 回 点 倍 層 枚 語 組 つ 個 名 社 the and for with from that this are was'.split(' '),
);

let ready;
const tokenizer = () =>
	(ready ??= new Promise((resolve, reject) => {
		const dicPath = path.join(path.dirname(createRequire(path.join(process.cwd(), 'package.json')).resolve('kuromoji/package.json')), 'dict');
		kuromoji.builder({ dicPath }).build((error, t) => (error ? reject(error) : resolve(t)));
	}));

const plain = (md) =>
	md
		.replace(/^(`{3,})[\s\S]*?^\1\s*$/gm, '\n')
		.replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$|https?:\/\/\S+/g, '\n')
		.replace(/\]\([^)]*\)/g, ']')
		.replace(/[#*`|[\]_>~-]+/g, (m) => (m === '-' ? '-' : ' '));

/** 続いている名詞は1語にまとめる（「短絡」「熱」「抵抗」→「短絡熱抵抗」）。 */
export async function countWords(markdown) {
	const t = await tokenizer();
	const counts = new Map();
	let run = [];
	const flush = () => {
		const word = run.join('').replace(/^[-・]+|[-・]+$/g, '');
		run = [];
		if (word.length < 2 || STOP.has(word) || STOP.has(word.toLowerCase()) || /^[\d.,%:/-]+$/.test(word) || /^[ぁ-ん]{1,2}$/.test(word)) return;
		counts.set(word, (counts.get(word) ?? 0) + 1);
	};
	// 英数字の語（OpenFOAM、abc-1.2-8b など）は、解析器に渡すと細かく割れるので先に取り出す。
	for (const piece of plain(markdown).split(/([A-Za-z][A-Za-z0-9.+#-]*[A-Za-z0-9+#]|[\n。、「」（）()：:])/)) {
		if (/^[A-Za-z]/.test(piece)) {
			flush();
			run = [piece];
			flush();
			continue;
		}
		for (const k of t.tokenize(piece)) {
			const noun = k.pos === '名詞' && !['非自立', '代名詞', '数', '副詞可能', '特殊'].includes(k.pos_detail_1);
			if (noun && !(k.pos_detail_1 === '接尾' && !run.length)) run.push(k.surface_form);
			else flush();
		}
		flush();
	}
	return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'));
}
