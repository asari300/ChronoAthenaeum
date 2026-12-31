// 1週間分の採点を集計して ratings/weekly/<週>.md を書く。
//   node scripts/summarize-ratings.mjs [2026-w53]
// 「所見」は人か収集役が書く欄で、作り直しても消さない。
import fs from 'node:fs';
import path from 'node:path';
import { backfilledDays } from '../lib/backfill.mjs';
import { isoWeek, jstDate, todayJst, weekRange } from '../lib/dates.mjs';
import { AXES, axesOf, mainOf, starsOf } from '../lib/rating-key.mjs';
import { readRatings } from '../lib/ratings.mjs';
import { STACKS, loadTasks, readPages } from '../lib/stacks.mjs';
import { TRACKS, trackOf } from '../lib/tracks.mjs';

const START = '<!-- commentary:start -->';
const END = '<!-- commentary:end -->';
const average = (list) => (list.length ? (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1) : '—');
/** 採点の文章を Markdown の1行に収め、表や見出しやリンクとして働かないようにする。 */
const inline = (text) => text
		.replace(/\s+/g, ' ')
		.replace(/[<>[\]|]/g, (c) => ({ '<': '＜', '>': '＞', '[': '［', ']': '］', '|': '｜' })[c])
		.replace(/[\\`*_#!~]/g, '\\$&')
		.trim();

export function summarize(week, { ratings, pages, tasks, commentary = '' }) {
	const { from, to } = weekRange(week);
	const inWeek = (date) => date >= from && date <= to;
	const given = (r) => axesOf(r.key).filter((x) => starsOf(r, x.id));
	const touched = ratings.filter((r) => inWeek(jstDate(r.updatedAt)) && (given(r).length || r.comment));
	// 語学と趣味は、技術の平均に混ぜず、最後に分けて出す。
	const rated = touched.filter((r) => !trackOf(r.key));
	const scored = rated.filter((r) => AXES.some((x) => starsOf(r, x.id)));
	/** その軸に付けたものだけの平均。付けていないものは、低い採点と混ぜない。 */
	const averageOf = (list, axis) => average(list.map((r) => starsOf(r, axis)).filter(Boolean));
	const averages = AXES.map((x) => ({ ...x, n: scored.filter((r) => starsOf(r, x.id)).length })).filter((x) => x.n).map((x) => `${x.label} ${averageOf(scored, x.id)}（${x.n}件）`).join('、');
	const topics = pages.filter((p) => p.data?.level === 'topic');
	const items = pages.filter((p) => ['topic', 'lesson', 'story'].includes(p.data?.level));
	const title = (r) => items.find((t) => t.id === r.key)?.data.title ?? r.title ?? r.key;
	const done = new Set(ratings.filter((r) => starsOf(r)).map((r) => r.key));
	const backfilled = backfilledDays(pages);
	const collected = topics.filter((t) => inWeek(t.data.date) && !backfilled.has(t.data.date));
	// 過去の日の記事は、書いた週に、別に数える。
	const later = topics.filter((t) => backfilled.has(t.data.date) && inWeek(backfilled.get(t.data.date)));
	const laterText = later.length ? `ほかに、過去の日の記事をあとから${later.length}件作り、うち${later.filter((t) => done.has(t.id)).length}件が採点済みです。` : '';
	const missed = collected.filter((t) => !done.has(t.id));
	const old = new Set(topics.filter((t) => t.data.lookback).map((t) => t.id));
	const link = (r) => `[${inline(title(r))}](../../${r.key}/)${old.has(r.key) ? '（過去の出来事）' : ''}${backfilled.has(r.key.slice(0, 10)) ? '（あとから作成）' : ''}`;
	const byStars = [...scored].sort((a, b) => starsOf(b) - starsOf(a) || a.key.localeCompare(b.key));

	const rows = tasks
		.map((t) => ({ t, list: scored.filter((r) => r.task === t.id) }))
		.filter(({ list }) => list.length)
		.map(({ t, list }) => {
			const impacts = list.map((r) => r.impact).filter(Boolean);
			return `| ${t.label} | ${list.length} | ${AXES.map((x) => averageOf(list, x.id)).join(' | ')} | ${average(impacts)} |`;
		});
	const tracks = TRACKS.map((track) => {
		const list = items.filter((p) => trackOf(p.id)?.id === track.id && inWeek(p.data.date));
		const stars = touched.filter((r) => trackOf(r.key)?.id === track.id && starsOf(r, mainOf(r.key))).sort((a, b) => a.key.localeCompare(b.key));
		return { ...track, n: list.length, stars };
	}).filter((t) => t.n || t.stars.length);
	const count = `済 ${collected.length - missed.length} / 蒐集 ${collected.length}`;
	const summary = `${count}。${scored.length ? `この週に付けた☆の平均は、${averages}` : 'この週に付けた☆はありません'}。${laterText}`;

	const out = [
		'---',
		'level: ratings',
		`title: ${JSON.stringify(`${week.slice(0, 4)}年 第${Number(week.slice(6))}週の採点`)}`,
		`summary: ${JSON.stringify(summary)}`,
		`period: { from: "${from}", to: "${to}" }`,
		'---',
		'',
		`採点が済んだ（関心度を付けた）トピックは **${collected.length - missed.length}件**、集めたトピックは **${collected.length}件**です。${scored.length ? `この週に付けた☆の平均は、${averages} でした。` : ''}${laterText}`,
		'',
		'## 所見',
		'',
		START,
		commentary.trim() || '（まだ書かれていません）',
		END,
		'',
	];
	if (rows.length)
		out.push('## テーマごとの平均', '', `| テーマ | 件数 | ${AXES.map((x) => x.label).join(' | ')} | 影響度の見立て |`, `| --- | ---: | ${AXES.map(() => '---:').join(' | ')} | ---: |`, ...rows, '');
	if (byStars.length)
		out.push('## 採点したもの', '', ...byStars.map((r) => `- ${link(r)}: ${AXES.filter((x) => starsOf(r, x.id)).map((x) => `${x.label} ${'★'.repeat(starsOf(r, x.id))}`).join('、')}`), '');
	const comments = touched.filter((r) => r.comment);
	if (comments.length) out.push('## コメント', '', ...comments.map((r) => `- ${link(r)}: ${inline(r.comment)}`), '');
	if (missed.length) out.push('## まだ採点していないもの', '', ...missed.map((t) => `- ${link({ key: t.id })}`), '');
	for (const { id, label, n, stars } of tracks) {
		const axis = id === 'language' ? '理解度' : '関心度';
		out.push(`## ${label}`, '', `この週の${id === 'language' ? '課' : '記事'}は${n}件です。${stars.length ? `${axis}の平均は ${average(stars.map((r) => starsOf(r, mainOf(r.key))))}（${stars.length}件）でした。` : ''}`, '');
		if (stars.length) out.push(...stars.map((r) => `- ${link(r)}: ${given(r).map((x) => `${x.label} ${'★'.repeat(starsOf(r, x.id))}`).join('、')}`), '');
	}
	return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const week = (process.argv[2] ?? isoWeek(todayJst())).toLowerCase();
	const file = path.join(STACKS, 'ratings/weekly', `${week}.md`);
	const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
	const commentary = old.includes(START) ? old.slice(old.indexOf(START) + START.length, old.indexOf(END)) : '';
	const text = summarize(week, { ratings: await readRatings(STACKS), pages: readPages(), tasks: loadTasks(), commentary });
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text);
	console.log(path.relative(process.cwd(), file));
}
