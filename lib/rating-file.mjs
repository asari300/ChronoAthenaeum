// 採点のファイル。1つのトピックに1つ（ratings/items/<年>/<日付>__<テーマ>__<トピック>.md）。
//   frontmatter … 軸ごとの☆、学習の印、項目ごとに変えた日時
//   本文        … コメント
// 記事のファイルは収集だけが、採点のファイルは☆のボタンだけが書くので、両者は衝突しない。
import { parse } from 'yaml';
import { normalizeRating } from './rating-key.mjs';

const flow = (v) =>
	v && typeof v === 'object' ? `{ ${Object.entries(v).map(([k, x]) => `${k}: ${JSON.stringify(x)}`).join(', ')} }` : JSON.stringify(v);

/** 値は JSON の書き方にそろえる（YAML としてもそのまま読める）。 */
export function ratingFile(rating) {
	const { comment, ...front } = rating;
	const lines = Object.entries(front).map(([k, v]) => `${k}: ${flow(v)}`);
	return `---\n${lines.join('\n')}\n---\n${comment ? `\n${comment}\n` : ''}`;
}

export function parseRating(text) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
	if (!m) throw new Error('frontmatter がありません');
	return normalizeRating({ ...parse(m[1]), comment: m[2] });
}
