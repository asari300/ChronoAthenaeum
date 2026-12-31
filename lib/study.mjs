// 学習の進み具合の形。ブラウザ、Cloudflare Worker、Node が同じものを使うので、Node だけの機能は使わない。
//   { "<日付/テーマ/トピック>": { "<カードの id>": { step, due, at } } }
// 保存先は WanderersStacks の study/<カードの年>-q<四半期>.json。1枚を1行に書く。
// 語学で1日に20枚ほど増えるので、GitHub が一度に返せる大きさ（1MB）を超えないよう、3か月ごとに分ける。
import { KEY } from './rating-key.mjs';

/** 正解を重ねたときの間隔（日）。step は、この並びの何番目まで進んだか。-1 は、間違えたまま。 */
export const STEPS = [1, 3, 7, 16, 35, 90];

const CARD = /^[a-z0-9-]{1,80}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILE = /^study\/\d{4}-q[1-4]\.json$/;
const fileOf = (key) => `study/${key.slice(0, 4)}-q${Math.ceil(Number(key.slice(5, 7)) / 3)}.json`;
export const isStudyFile = (path) => FILE.test(path);

/** 形を確かめてそろえる。1つでもおかしければ、全体を受け取らない。 */
export function normalizeStudy(input, now = new Date()) {
	const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
	if (!object(input)) throw new Error('学習の記録の形が正しくありません');
	const out = {};
	for (const [key, cards] of Object.entries(input)) {
		if (!KEY.test(key) || !object(cards)) throw new Error('学習の記録の対象が正しくありません');
		out[key] = {};
		for (const [id, c] of Object.entries(cards)) {
			const at = new Date(c?.at);
			if (!CARD.test(id) || !Number.isInteger(c?.step) || c.step < -1 || c.step >= STEPS.length || !DAY.test(c.due) || Number.isNaN(at.getTime()))
				throw new Error('学習の記録の形が正しくありません');
			// 時計の進んだ端末の記録が、いつまでも勝ち続けないようにする。
			out[key][id] = { step: c.step, due: c.due, at: (at > now ? now : at).toISOString() };
		}
	}
	return out;
}

/** 同じカードの2つの記録のうち、あとで答えたほう。どちらを先に渡しても同じ結果になる。 */
export function newer(a, b) {
	if (!a || !b) return a ?? b;
	const order = (c) => `${c.at} ${c.due} ${c.step}`;
	return order(a) >= order(b) ? a : b;
}

/** カードごとに、あとで答えたほうを残す。 */
export function mergeStudy(a, b) {
	const out = { ...a };
	for (const [key, cards] of Object.entries(b)) {
		out[key] = { ...out[key] };
		for (const [id, c] of Object.entries(cards)) out[key][id] = newer(out[key][id], c);
	}
	return out;
}

/** 保存先のファイルごとに分ける。 */
export function byFile(study) {
	const files = {};
	for (const [key, cards] of Object.entries(study)) (files[fileOf(key)] ??= {})[key] = cards;
	return files;
}

const sorted = (o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));
/** 並びを決めて1枚1行で書く。差分が、答えたカードの行だけになる。 */
export const studyFile = (study) =>
	`{\n${sorted(study).map(([key, cards]) => `  ${JSON.stringify(key)}: {\n${sorted(cards).map(([id, c]) => `    ${JSON.stringify(id)}: ${JSON.stringify(c)}`).join(',\n')}\n  }`).join(',\n')}\n}\n`;
export const parseStudy = (text) => normalizeStudy(JSON.parse(text));

/** 渡した記録と同じカードだけを取り出す。 */
export const pickStudy = (all, wanted) =>
	Object.fromEntries(Object.entries(wanted).map(([key, cards]) => [key, Object.fromEntries(Object.keys(cards).map((id) => [id, all[key][id]]))]));
