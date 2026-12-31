// 1週間分の採点を集計して ratings/weekly/<週>.md を書く。
//   node scripts/summarize-ratings.mjs [2026-w53]
// 「所見」は人か収集役が書く欄で、作り直しても消さない。
import fs from 'node:fs';
import path from 'node:path';
import { isoWeek, jstDate, todayJst, weekRange } from '../lib/dates.mjs';
import { readRatings } from '../lib/ratings.mjs';
import { STACKS, loadTasks, readPages } from '../lib/stacks.mjs';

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
	const rated = ratings.filter((r) => inWeek(jstDate(r.updatedAt)) && (r.stars > 0 || r.comment));
	const scored = rated.filter((r) => r.stars > 0);
	const topics = pages.filter((p) => p.data?.level === 'topic');
	const title = (r) => topics.find((t) => t.id === r.key)?.data.title ?? r.title ?? r.key;
	const done = new Set(ratings.filter((r) => r.stars > 0).map((r) => r.key));
	const collected = topics.filter((t) => inWeek(t.data.date));
	const missed = collected.filter((t) => !done.has(t.id));
	const link = (r) => `[${inline(title(r))}](../../${r.key}/)`;
	const byStars = [...scored].sort((a, b) => b.stars - a.stars || a.key.localeCompare(b.key));

	const rows = tasks
		.map((t) => ({ t, list: scored.filter((r) => r.task === t.id) }))
		.filter(({ list }) => list.length)
		.map(({ t, list }) => {
			const impacts = list.map((r) => r.impact).filter(Boolean);
			return `| ${t.label} | ${list.length} | ${average(list.map((r) => r.stars))} | ${average(impacts)} |`;
		});
	const count = `済 ${collected.length - missed.length} / 蒐集 ${collected.length}`;
	const summary = `${count}。${scored.length ? `この週に付けた☆の平均は ${average(scored.map((r) => r.stars))}` : 'この週に付けた☆はありません'}。`;

	const out = [
		'---',
		'level: ratings',
		`title: ${JSON.stringify(`${week.slice(0, 4)}年 第${Number(week.slice(6))}週の採点`)}`,
		`summary: ${JSON.stringify(summary)}`,
		`period: { from: "${from}", to: "${to}" }`,
		'---',
		'',
		`採点が済んだトピックは **${collected.length - missed.length}件**、集めたトピックは **${collected.length}件**です。${scored.length ? `この週に付けた☆の平均は ${average(scored.map((r) => r.stars))} でした。` : ''}`,
		'',
		'## 所見',
		'',
		START,
		commentary.trim() || '（まだ書かれていません）',
		END,
		'',
	];
	if (rows.length)
		out.push('## テーマごとの平均', '', '| テーマ | 件数 | 自分の☆ | 影響度の見立て |', '| --- | ---: | ---: | ---: |', ...rows, '');
	if (byStars.length)
		out.push('## 採点したもの', '', ...byStars.map((r) => `- ${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)} ${link(r)}`), '');
	const comments = rated.filter((r) => r.comment);
	if (comments.length) out.push('## コメント', '', ...comments.map((r) => `- ${link(r)}: ${inline(r.comment)}`), '');
	if (missed.length) out.push('## まだ採点していないもの', '', ...missed.map((t) => `- ${link({ key: t.id })}`), '');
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
