// 採点データの形。ブラウザ、Cloudflare Worker、Node が同じものを使うので、Node だけの機能は使わない。
export const KEY = /^\d{4}-\d{2}-\d{2}\/[a-z0-9-]{1,60}\/[a-z0-9-]{1,100}$/;

/** 項目のキー（日付/タスク/トピック）を保存先のパスにする。1項目1ファイルなので、端末が違っても衝突しにくい。 */
export function ratingPath(key) {
	if (!KEY.test(key)) throw new Error('採点の対象が正しくありません');
	return `ratings/items/${key.slice(0, 4)}/${key.replaceAll('/', '__')}.json`;
}

export const MAX_COMMENT = 4000;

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
		schema: 1,
		key,
		date,
		task,
		title: String(title).slice(0, 300),
		...(Number.isInteger(impact) ? { impact } : {}),
		stars,
		comment,
		/** 学習カードを作ってほしいという印 */
		study,
		updatedAt: updated.toISOString(),
	};
}

/** ファイルに書く形。 */
export const ratingFile = (rating) => `${JSON.stringify(rating, null, 2)}\n`;
