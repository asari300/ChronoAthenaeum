// 出どころの国と、公開・非公開の区分。サイト、検査、統計が同じ名前を使う。

import { MAIN, starsOf } from './rating-key.mjs';

/** ISO 3166-1 の2文字。INT = 国際機関や国をまたぐ共同体、不明 = 確かめられなかった */
export const COUNTRY = /^([A-Z]{2}|INT|不明)$/;

const names = new Intl.DisplayNames(['ja'], { type: 'region' });
export const countryName = (code) =>
	code === 'INT' ? '国際' : code === '不明' ? '不明' : code === 'HK' ? '香港' : code === 'US' ? '米国' : code === 'GB' ? '英国' : names.of(code);

export const OPENNESS = {
	open: 'オープン',
	restricted: '条件付き公開',
	proprietary: 'プロプライエタリ',
	concept: '理論・手法',
	unknown: '不明',
};

/** トピックの国は、一次情報の国を合わせたもの。二次情報（まとめ記事など）の国は数えない。 */
export function topicCountries(sources) {
	const primary = sources.filter((s) => (s.kind ?? 'primary') === 'primary');
	const all = [...new Set((primary.length ? primary : sources).flatMap((s) => s.countries ?? ['不明']))];
	const known = all.filter((c) => c !== '不明');
	return known.length ? known : ['不明'];
}

/**
 * 期間中のトピックを、分野・国・公開区分ごとに数える。
 * 未採点は☆の平均に入れず、別に数える。1件が複数の国にまたがるときは、それぞれの国に数える。
 * ☆は軸ごとに数える。その軸に付けていないものは、その軸の未採点になる。
 */
export function tally(topics, ratings, groupsOf, axis = MAIN) {
	const stars = new Map(ratings.map((r) => [r.key, starsOf(r, axis)]));
	const rows = new Map();
	for (const topic of topics)
		for (const { id, label } of groupsOf(topic)) {
			const row = rows.get(id) ?? { id, label, total: 0, unrated: 0, byStar: [0, 0, 0, 0, 0] };
			const s = stars.get(topic.key) ?? 0;
			row.total++;
			if (s) row.byStar[s - 1]++;
			else row.unrated++;
			rows.set(id, row);
		}
	return [...rows.values()]
		.map((r) => {
			const rated = r.total - r.unrated;
			const sum = r.byStar.reduce((n, c, i) => n + c * (i + 1), 0);
			return { ...r, rated, sum, average: rated ? sum / rated : null };
		})
		.sort((a, b) => b.total - a.total || b.sum - a.sum || a.label.localeCompare(b.label, 'ja'));
}
