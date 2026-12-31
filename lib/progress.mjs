// 1日の採点が終わったかどうか。ビルド、ブラウザ、試験が同じものを使う。
//
// 「終わった」の決め方:
//   - その日の技術のトピックすべてに、個別ページの4つの軸の☆がそろっている。同じ日に足した Part 2 も含む。
//   - 一覧で付けられる関心度だけでは終わりにしない。コメントは、無くてもよい。
//   - 語学と趣味は数えない（「済 / 蒐集」と同じ。飛ばせる分なので）。
//   - あとから作った過去の日も、同じ決め方にする。
// ☆を取り消したり、その日にトピックが増えたりすれば、終わっていない日に戻る。
import { axesOf, starsOf } from './rating-key.mjs';

export const fullyRated = (key, rating) => axesOf(key).every((x) => starsOf(rating, x.id) > 0);

/** @param {string[]} keys その日のトピック  @param {(key: string) => any} ratingOf */
export const dayDone = (keys, ratingOf) => keys.length > 0 && keys.every((k) => fullyRated(k, ratingOf(k)));

/** サイドバーに、いま見ている日のほかに並べる、終わっていない日の数 */
export const OPEN_DAYS = 7;

/** 日付（新しい順）を、終わった日と、終わっていない日に分ける。 */
export function splitDays(days, ratingOf) {
	const done = [];
	const open = [];
	for (const [date, keys] of Object.entries(days).sort(([a], [b]) => (a < b ? 1 : -1))) (dayDone(keys, ratingOf) ? done : open).push(date);
	return { done, open };
}

/** ratings/items のファイル名から、採点の対象を読む。採点のファイルでなければ undefined。 */
export const keyOfFile = (path) => /^\d{4}\/(\d{4}-\d{2}-\d{2})__([a-z0-9-]+)__([a-z0-9-]+)\.md$/.exec(path)?.slice(1).join('/');
