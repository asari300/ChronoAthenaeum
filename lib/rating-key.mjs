// 採点データの形。ブラウザ、Cloudflare Worker、Node が同じものを使うので、Node だけの機能は使わない。
//
// 1つのトピックに1つのファイル（ratings/items/<年>/<日付>__<テーマ>__<トピック>.md）。
//   frontmatter … ☆、学習の印、日時など
//   本文        … コメント
// 記事のファイルは収集だけが、採点のファイルは☆のボタンだけが書くので、両者は衝突しない。
import { parse } from 'yaml';

export const KEY = /^\d{4}-\d{2}-\d{2}\/[a-z0-9-]{1,60}\/[a-z0-9-]{1,100}$/;
export const MAX_COMMENT = 4000;

/** 項目のキー（日付/テーマ/トピック）を保存先のパスにする。 */
export function ratingPath(key) {
	if (!KEY.test(key)) throw new Error('採点の対象が正しくありません');
	return `ratings/items/${key.slice(0, 4)}/${key.replaceAll('/', '__')}.md`;
}

export function normalizeRating(input, now = new Date()) {
	const { key, stars, comment = '', title = '', impact, study = false } = input ?? {};
	if (typeof key !== 'string' || !KEY.test(key)) throw new Error('採点の対象が正しくありません');
	if (!Number.isInteger(stars) || stars < 0 || stars > 5) throw new Error('☆は0から5の整数です');
	if (typeof comment !== 'string' || comment.length > MAX_COMMENT)
		throw new Error(`コメントは${MAX_COMMENT}文字までです`);
	if (typeof study !== 'boolean') throw new Error('study は true か false です');
	const updated = new Date(input.updatedAt ?? now);
	if (Number.isNaN(updated.getTime())) throw new Error('日時が正しくありません');
	const [date, task] = key.split('/');
	return {
		key,
		date,
		task,
		title: String(title).slice(0, 300),
		...(Number.isInteger(impact) ? { impact } : {}),
		stars,
		/** 学習カードを作ってほしいという印 */
		study,
		updatedAt: updated.toISOString(),
		comment: comment.replace(/\r\n/g, '\n').trim(),
	};
}

/** ファイルに書く形。値は JSON の書き方にそろえる（YAML としてもそのまま読める）。 */
export function ratingFile(rating) {
	const { comment, ...front } = rating;
	const lines = Object.entries(front).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
	return `---\n${lines.join('\n')}\n---\n${comment ? `\n${comment}\n` : ''}`;
}

export function parseRating(text) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
	if (!m) throw new Error('frontmatter がありません');
	return normalizeRating({ ...parse(m[1]), comment: m[2] });
}

/** 同じトピックの採点が2つあるときは、新しいほうを残す。 */
export const newer = (a, b) => (!a ? b : !b ? a : a.updatedAt > b.updatedAt ? a : b);
