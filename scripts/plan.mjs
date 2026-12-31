// その日に集めるものと、見る期間を JSON で出す。
//   node scripts/plan.mjs [YYYY-MM-DD]
import { addDays, isDate, isoWeek, isoWeekday, previousMonth, todayJst } from '../lib/dates.mjs';
import { readDecks } from '../lib/cards.mjs';
import { readRatings } from '../lib/ratings.mjs';
import { STACKS, loadFoundations, loadTasks, readPages, writerModel } from '../lib/stacks.mjs';

/** 1日に出すトピックの数。曜日が変わっても読む量がそろうように、ここで配分する。 */
export const DAILY_TOPICS = 7;
/** 週や月のまとめを読む手間を、トピック何件分とみるか */
const DIGEST_COST = 1;
/** 動くスライドを作る曜日（土、日）。その日の基盤技術を1件、スライドと動画でも説明する。 */
const DEEP_DAYS = [6, 7];
/** スライドを読む手間を、トピック何件分とみるか */
const DEEP_COST = 1;
/** ニュースに割り当てる順。先に並ぶものから1件ずつ配る。 */
const NEWS_ORDER = ['llm-news', 'cae-news', 'cv-news', 'minecraft-news'];

export function planFor(date, { tasks, foundations, pages, ratings = [], decks = [], model = ['不明'], now = new Date() }) {
	const weekday = isoWeekday(date);
	const due = (task) => task.schedule.type === 'daily' || task.schedule.days.includes(weekday);
	const done = new Set(pages.filter((p) => p.data?.level === 'task').map((p) => p.id));
	const has = (id) => pages.some((p) => p.id === id);

	const list = tasks.filter(due).map((task) => {
		// 前回うまく確かめられた時刻の続きから見る。失敗した日の分は次の回が拾う。
		const last = pages
			.filter((p) => p.data?.level === 'task' && p.data.task === task.id && p.data.date < date)
			.filter((p) => p.data.checkedUntil && p.data.status !== 'failed')
			.map((p) => p.data.checkedUntil)
			.sort((a, b) => Date.parse(a) - Date.parse(b))
			.at(-1);
		const fallback = new Date(now.getTime() - task.lookback * 86400000).toISOString();
		return {
			id: task.id,
			label: task.label,
			since: last ? new Date(last).toISOString() : fallback,
			sinceIs: last ? '前回の続き' : `初回（${task.lookback}日前から）`,
			sections: (task.sections ?? []).map((s) => s.id),
			repos: task.repos ?? [],
			focus: task.focus,
			sources: task.sources ?? [],
			alreadyWritten: done.has(`${date}/${task.id}`),
		};
	});

	const made = new Set(decks.map((d) => d.data?.key));
	const study = ratings.filter((r) => r.study && !made.has(r.key)).map(({ key, title, comment }) => ({ key, title, comment }));

	const used = new Set(pages.map((p) => p.data?.foundationId).filter(Boolean));
	const lastWeek = isoWeek(addDays(date, -7));
	const lastMonth = previousMonth(date);
	// 月曜や1日の回が失敗しても、次の日の回が作る。記録が1日も無い期間は作らない。
	const dates = pages.filter((p) => p.data?.level === 'day').map((p) => p.data.date);
	const digests = [];
	if (!has(`weekly/${lastWeek}`) && dates.some((d) => isoWeek(d) === lastWeek))
		digests.push({ level: 'weekly', id: lastWeek });
	if (!has(`monthly/${lastMonth}`) && dates.some((d) => d.startsWith(lastMonth)))
		digests.push({ level: 'monthly', id: lastMonth });

	// 週1回のソフトは1件ずつ、技術紹介は1件。残りをニュースに配る。
	const fixed = list.filter((t) => !NEWS_ORDER.includes(t.id));
	const news = NEWS_ORDER.map((id) => list.find((t) => t.id === id)).filter(Boolean);
	for (const t of list) t.topics = NEWS_ORDER.includes(t.id) ? 0 : 1;
	const nextFoundation = foundations.find((f) => !used.has(f.id)) ?? null;
	const deepDive = DEEP_DAYS.includes(weekday) && nextFoundation !== null;
	let left = Math.max(DAILY_TOPICS - fixed.length - digests.length * DIGEST_COST - (deepDive ? DEEP_COST : 0), 2);
	for (let i = 0; left > 0 && news.length; i = (i + 1) % news.length, left--) news[i].topics++;

	return {
		date,
		until: now.toISOString(),
		/** 記事の model に書く値。利用者が決めたもので、推測では書かない */
		model,
		folder: `days/${date.slice(0, 4)}/${date}`,
		tasks: list,
		nextFoundation,
		/** true なら、nextFoundation を動くスライドにもする（docs/deep.md） */
		deepDive,
		remainingFoundations: foundations.filter((f) => !used.has(f.id)).length,
		digests,
		study,
		budget: { topics: DAILY_TOPICS, charsPerTopic: [600, 900], minutes: '12〜16' },
		recentUrls: recentUrls(pages, date),
	};
}

/** 直近30日に取り上げた URL。同じ話を二度書かないために使う。 */
function recentUrls(pages, date) {
	const from = addDays(date, -30);
	const urls = pages
		.filter((p) => p.data?.level === 'topic' && p.data.date >= from)
		.flatMap((p) => (p.data.sources ?? []).map((s) => s.url));
	return [...new Set(urls)].sort();
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const date = process.argv[2] ?? todayJst();
	if (!isDate(date)) {
		console.error('日付は 2026-12-31 の形で指定してください');
		process.exit(1);
	}
	const plan = planFor(date, { tasks: loadTasks(), foundations: loadFoundations(), pages: readPages(), ratings: await readRatings(STACKS), decks: readDecks(STACKS), model: writerModel() });
	console.log(JSON.stringify(plan, null, 2));
	if (date !== todayJst()) console.error(`注意: 今日（${todayJst()}）ではない日付です`);
}
