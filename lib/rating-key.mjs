// 採点データの形。ブラウザ、Cloudflare Worker、Node が同じものを使うので、Node だけの機能は使わない。
// ファイルに書く形は lib/rating-file.mjs。

import { trackOf } from './tracks.mjs';

/**
 * ☆の軸。足すときは、ここに1行足すだけでよい（id は英小文字。あとから変えない）。
 * 先頭が主な軸で、一覧のページに出る☆、「済」の数え方、統計の初めの表示に使う。
 */
export const AXES = [
	{ id: 'interest', label: '関心度' },
	{ id: 'importance', label: '重要度' },
	{ id: 'taste', label: '好み' },
	{ id: 'unfamiliar', label: '未知度' },
];
export const MAIN = AXES[0].id;
/** 語学の課には、記事の4つの軸の代わりに、これだけを付ける。 */
export const LESSON_AXES = [{ id: 'understanding', label: '理解度' }];

/** その記事に付ける軸。先頭が、一覧に出る☆と「済」の数え方に使う軸。 */
export const axesOf = (key) => (trackOf(key)?.id === 'language' ? LESSON_AXES : AXES);
export const mainOf = (key) => axesOf(key)[0].id;

/**
 * 理解度の☆の数ごとに、どの段階の問題まで出すか（☆0〜☆5。段階は lib/lessons.mjs）。
 * ☆が少ないほど多い。☆0 は、まだ付けていないとき。逆に「☆が多いほど多く」したければ、[1, 0, 1, 2, 3, 4] に変える。
 */
const REVIEW = [1, 4, 3, 2, 1, 0];
export const reviewLevel = (rating) => REVIEW[starsOf(rating, 'understanding')];

/**
 * 未知度の☆の数ごとの、学習カードの最初に置く基礎の問題の数（☆0〜☆5。☆0 は、まだ付けていないとき）。
 * トピックそのものの問題（4〜8問）は、これとは別に作る。
 * FROM_BASICS は、基礎から学ぶと決めた分野（lib/basics.mjs）。付けていなければ10問で、低くしても0にはならない。
 */
const BASICS = [0, 0, 0, 4, 7, 10];
const FROM_BASICS = [10, 4, 5, 6, 8, 10];
export const basicsFor = (rating, always = false) => (always ? FROM_BASICS : BASICS)[starsOf(rating, 'unfamiliar')];

export const KEY = /^\d{4}-\d{2}-\d{2}\/[a-z0-9-]{1,60}\/[a-z0-9-]{1,100}$/;
export const MAX_COMMENT = 4000;
const AXIS_ID = /^[a-z]{1,20}$/;

/** 項目のキー（日付/テーマ/トピック）を保存先のパスにする。 */
export function ratingPath(key) {
	if (!KEY.test(key)) throw new Error('採点の対象が正しくありません');
	return `ratings/items/${key.slice(0, 4)}/${key.replaceAll('/', '__')}.md`;
}

/** ある軸の☆。0 は未採点。 */
export const starsOf = (rating, axis = MAIN) => rating?.stars?.[axis] ?? 0;

/**
 * 形をそろえる。付けた項目だけを持ち、項目ごとに変えた日時（changedAt）を残す。
 * 前の形（stars が1つの数）は、関心度として読む。
 */
export function normalizeRating(input, now = new Date()) {
	const { key, title = '', impact, comment, study } = input ?? {};
	if (typeof key !== 'string' || !KEY.test(key)) throw new Error('採点の対象が正しくありません');
	const old = typeof input.stars === 'number';
	const stars = old ? { [MAIN]: input.stars } : (input.stars ?? {});
	if (typeof stars !== 'object' || Array.isArray(stars) || Object.keys(stars).length > 20) throw new Error('☆の形が正しくありません');
	for (const [axis, n] of Object.entries(stars)) {
		if (!AXIS_ID.test(axis)) throw new Error('☆の軸が正しくありません');
		if (!Number.isInteger(n) || n < 0 || n > 5) throw new Error('☆は0から5の整数です');
	}
	if (comment !== undefined && (typeof comment !== 'string' || comment.length > MAX_COMMENT)) throw new Error(`コメントは${MAX_COMMENT}文字までです`);
	if (study !== undefined && typeof study !== 'boolean') throw new Error('study は true か false です');

	// 時計の進んだ端末の採点が、いつまでも勝ち続けないようにする。
	const time = (value) => {
		const t = new Date(value ?? now);
		if (Number.isNaN(t.getTime())) throw new Error('日時が正しくありません');
		return (t > now ? now : t).toISOString();
	};
	const at = (field) => time(input.changedAt?.[field] ?? input.updatedAt);
	const out = { stars: {}, changedAt: {} };
	for (const axis of Object.keys(stars)) {
		out.stars[axis] = stars[axis];
		out.changedAt[axis] = at(axis);
	}
	// 前の形の空のコメントは「書いていない」であって、「消した」ではない。
	if (comment !== undefined && (comment.trim() || (!old && input.changedAt?.comment))) {
		out.comment = comment.replace(/\r\n/g, '\n').trim();
		out.changedAt.comment = at('comment');
	}
	if (study !== undefined && (study || (!old && input.changedAt?.study))) {
		out.study = study;
		out.changedAt.study = at('study');
	}
	return finish({ key, title: String(title).slice(0, 300), impact, ...out });
}

function finish({ key, title, impact, stars, changedAt, comment = '', study = false }) {
	const [date, task] = key.split('/');
	return {
		key,
		date,
		task,
		title,
		...(Number.isInteger(impact) ? { impact } : {}),
		stars,
		/** 学習カードを作ってほしいという印 */
		study,
		changedAt,
		updatedAt: Object.values(changedAt).sort().at(-1) ?? new Date(0).toISOString(),
		comment,
	};
}

/**
 * 同じトピックの2つの採点を合わせる。軸、コメント、学習の印のそれぞれで、あとから変えたほうを残す。
 * どちらを先に渡しても同じ結果になる。
 */
export function mergeRating(a, b) {
	if (!a || !b) return a ?? b;
	const value = (r, field) => (field === 'comment' || field === 'study' ? r[field] : r.stars[field]);
	const pick = (field) => {
		const [x, y] = [a.changedAt[field] ?? '', b.changedAt[field] ?? ''];
		if (x !== y) return x > y ? a : b;
		return JSON.stringify(value(a, field)) >= JSON.stringify(value(b, field)) ? a : b;
	};
	const fields = [...new Set([...Object.keys(a.changedAt), ...Object.keys(b.changedAt)])];
	const [stars, changedAt, rest] = [{}, {}, {}];
	const order = (f) => (AXES.findIndex((x) => x.id === f) + 100) % 100; // 決まった並びにして、差分を小さくする
	for (const field of fields.sort((x, y) => order(x) - order(y) || x.localeCompare(y))) {
		const from = pick(field);
		changedAt[field] = from.changedAt[field];
		if (field === 'comment' || field === 'study') rest[field] = from[field];
		else stars[field] = from.stars[field];
	}
	const head = a.updatedAt >= b.updatedAt ? a : b;
	return finish({ key: a.key, title: head.title || a.title || b.title, impact: head.impact ?? a.impact ?? b.impact, stars, changedAt, ...rest });
}

export const sameRating = (a, b) => JSON.stringify(a) === JSON.stringify(b);
