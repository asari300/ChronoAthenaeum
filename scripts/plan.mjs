// その日に集めるものと、見る期間を JSON で出す。
//   node scripts/plan.mjs [YYYY-MM-DD]
//   node scripts/plan.mjs 2026-12-30   過去の日。その日で終わる期間だけを見る（あとから作るページ）
//   node scripts/plan.mjs --used <URL か言葉>   すでに取り上げていないかを、これまでの全部から探す
//   node scripts/plan.mjs 2026-12-31 --part 2 --tasks python,rust   同じ日に、選んだテーマだけをもう1回分集める
import { parseArgs } from 'node:util';
import { addDays, dayStart, isDate, isoWeek, isoWeekday, previousMonth, todayJst } from '../lib/dates.mjs';
import { fromBasics } from '../lib/basics.mjs';
import { basicCount, readDecks } from '../lib/cards.mjs';
import { basicsFor } from '../lib/rating-key.mjs';
import { loadSyllabus, nextUnit, weakLessons } from '../lib/lessons.mjs';
import { readRatings } from '../lib/ratings.mjs';
import { ROOT, STACKS, loadFoundations, loadTasks, readPages, writerModel } from '../lib/stacks.mjs';
import { trackOf } from '../lib/tracks.mjs';

/** 1日に出すトピックの数。曜日が変わっても読む量がそろうように、ここで配分する。 */
export const DAILY_TOPICS = 7;
/** 週や月のまとめを読む手間を、トピック何件分とみるか */
const DIGEST_COST = 1;
/** 動くスライドを作る曜日（土、日）。その日の基盤技術を1件、スライドと動画でも説明する。 */
const DEEP_DAYS = [6, 7];
/** スライドを読む手間を、トピック何件分とみるか */
const DEEP_COST = 1;
/** 1回に作る学習カードの組。1問ずつ出典で確かめるので、欲張らない。頼まれた順に、残りは次の回に作る */
export const STUDY_PER_RUN = 5;
/** ニュースに割り当てる順。先に並ぶものから1件ずつ配る。 */
const NEWS = ['llm-news', 'cae-news', 'cv-news', 'minecraft-news'];

export function planFor(date, { tasks: all, foundations, pages, ratings = [], decks = [], model = ['不明'], part = 1, only = null, now = new Date() }) {
	const weekday = isoWeekday(date);
	const tasks = all.filter((t) => !trackOf(t.id)); // 技術のニュース。語学と趣味は下で別に出す
	const on = (task, day) => task.schedule.type === 'daily' || task.schedule.days.includes(isoWeekday(day));
	// 過去の日で、毎朝の回のページが無ければ、あとから作るページ。
	const today = todayJst(now);
	const day = pages.find((p) => p.id === date);
	const past = date < today && (!day || !!day.data?.backfilled);
	const until = past ? dayStart(addDays(date, 1)) : now.toISOString();
	// 基盤技術は、その日のニュースではない。先の日の分を使い切らないよう、過去の日では取り上げない。
	const due = (task) => !(past && task.id === 'foundations') && (only ? only.includes(task.id) : on(task, date));
	/** 過去の日に見る期間の初め。1つ前の担当の日が終わったところから。 */
	const windowStart = (task) => {
		let d = addDays(date, -1);
		while (!on(task, d)) d = addDays(d, -1);
		return dayStart(addDays(d, 1));
	};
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
			since: past ? windowStart(task) : last ? new Date(last).toISOString() : fallback,
			sinceIs: past ? '1つ前の担当の日の終わり' : last ? '前回の続き' : `初回（${task.lookback}日前から）`,
			sections: (task.sections ?? []).map((s) => s.id),
			share: task.share,
			repos: task.repos ?? [],
			focus: task.focus,
			sources: task.sources ?? [],
			/** このテーマでこれまでに取り上げたもの（新しい順に30件）。過去の出来事を選ぶときに、重ならないか見る */
			past: pages
				.filter((p) => p.data?.level === 'topic' && p.data.task === task.id)
				.sort((a, b) => b.id.localeCompare(a.id))
				.slice(0, 30)
				.map((p) => ({ date: p.data.date, section: p.data.section, title: p.data.title, ...(p.data.lookback ? { lookback: p.data.lookback.id } : {}) })),
			alreadyWritten: done.has(`${date}/${task.id}`),
		};
	});

	// 学習カード。印が付いてまだ無いものは作り、あるものは、足りない基礎の問題を足す（未知度を上げたとき、基礎から学ぶ分野のとき）。
	const made = new Map(decks.map((d) => [d.data?.key, d.data]));
	const wanted = only || past ? [] : [...ratings].sort((a, b) => String(a.changedAt?.study).localeCompare(String(b.changedAt?.study))).flatMap((r) => {
		const [deck, basics] = [made.get(r.key), basicsFor(r, fromBasics(pages.find((p) => p.id === r.key)?.data, all))];
		const have = basicCount(deck);
		if (deck ? basics <= have : !r.study) return [];
		return [{ key: r.key, title: r.title, comment: r.comment, action: deck ? 'add-basics' : 'new', basics: basics - have }];
	});

	for (const id of only ?? []) if (!tasks.some((t) => t.id === id)) throw new Error(`collect/tasks.yaml に無いテーマです: ${id}`);

	const used = new Set(pages.map((p) => p.data?.foundationId).filter(Boolean));
	const lastWeek = isoWeek(addDays(date, -7));
	const lastMonth = previousMonth(date);
	// 月曜や1日の回が失敗しても、次の日の回が作る。記録が1日も無い期間と、あとから作った日しか無い期間は作らない。
	const dates = pages.filter((p) => p.data?.level === 'day' && !p.data.backfilled).map((p) => p.data.date);
	const digests = [];
	if (!only && !past && !has(`weekly/${lastWeek}`) && dates.some((d) => isoWeek(d) === lastWeek))
		digests.push({ level: 'weekly', id: lastWeek });
	if (!only && !past && !has(`monthly/${lastMonth}`) && dates.some((d) => d.startsWith(lastMonth)))
		digests.push({ level: 'monthly', id: lastMonth });

	// 週1回のソフトは1件ずつ、技術紹介は1件。残りをニュースに配る。
	const fixed = list.filter((t) => !NEWS.includes(t.id));
	const news = NEWS.map((id) => list.find((t) => t.id === id)).filter(Boolean);
	for (const t of list) t.topics = NEWS.includes(t.id) ? 0 : 1;
	// 同じ share のテーマは、1件だけふつうの長さ。どれにするかは、動きを見てから集める側が決める。
	const shared = only ? [] : [...new Set(fixed.map((t) => t.share).filter(Boolean))].map((share) => ({ tasks: fixed.filter((t) => t.share === share).map((t) => t.id), topics: 1 })).filter((g) => g.tasks.length > 1);
	// 残りは短く書くので、量としては数えない。どのテーマも、担当の日には必ず1件ある。
	const fixedTopics = fixed.length - shared.reduce((n, g) => n + g.tasks.length - g.topics, 0);
	const nextFoundation = past || only && !only.includes('foundations') ? null : foundations.find((f) => !used.has(f.id)) ?? null;
	const deepDive = !only && DEEP_DAYS.includes(weekday) && nextFoundation !== null;
	let left = Math.max(DAILY_TOPICS - fixedTopics - digests.length * DIGEST_COST - (deepDive ? DEEP_COST : 0), 2);
	for (let i = 0; left > 0 && news.length; i = (i + 1) % news.length, left--) news[i].topics++;
	// 件数が回らなかったニュースは、その日は担当にしない。次の担当の日に、前回の続きから見る。
	const planned = list.filter((t) => t.topics > 0);

	// 語学と趣味。毎朝の回だけで、過去の日と Part 2 では出さない。
	const extra = (track) => (only || past ? [] : all.filter((t) => trackOf(t.id)?.id === track && on(t, date)));
	const itemsOf = (task, level) => pages.filter((p) => p.data?.level === level && p.data.task === task.id).sort((a, b) => a.id.localeCompare(b.id));
	const languages = extra('language').map((task) => {
		const { code, script, ...rules } = task.language;
		const lessons = itemsOf(task, 'lesson');
		const written = lessons.filter((p) => p.data.date === date).length > 0;
		return {
			id: task.id,
			label: task.label,
			focus: task.focus,
			...rules,
			/** null なら、文法は最後まで進んだ。unit: review とし、理解度の低い単元から選ぶ */
			unit: nextUnit(loadSyllabus(ROOT, task.id), lessons.map((p) => p.data)),
			number: lessons.length + 1,
			/** これまでに教えた語。同じ語を新しい単語として出さず、例文ではなるべく使う */
			known: lessons.flatMap((p) => p.data.lesson.words.map((w) => w.text)),
			/** 理解度が低かった課。例文で、この語と形をもう一度使う */
			weak: weakLessons(lessons.map((p) => ({ id: p.id, ...p.data })), ratings).map((l) => ({ title: l.title, unit: l.lesson.unit, words: l.lesson.words.map((w) => w.text) })),
			alreadyWritten: written,
		};
	});
	const hobbies = extra('hobby').map((task) => ({
		id: task.id,
		label: task.label,
		nature: task.nature,
		chars: task.chars,
		focus: task.focus,
		sources: task.sources,
		/** これまでに取り上げた話の目印（story.id）。全部 */
		past: itemsOf(task, 'story').map((p) => p.data.story.id),
		alreadyWritten: itemsOf(task, 'story').some((p) => p.data.date === date),
	}));

	return {
		date,
		/** 2 以上のときは、テーマの index.md に part として書く */
		part,
		/** あとから作る日のとき、書いた日。日の index.md の backfilled に写す。毎朝の回では null */
		backfilled: past ? today : null,
		until,
		/** 記事の model に書く値。利用者が決めたもので、推測では書かない */
		model,
		folder: `days/${date.slice(0, 4)}/${date}`,
		tasks: planned,
		/** ここに並ぶテーマは、topics 件だけふつうの長さ（charsPerTopic）、残りは短く（charsShort）書く */
		shared,
		nextFoundation,
		/** true なら、nextFoundation を動くスライドにもする（docs/deep.md） */
		deepDive,
		remainingFoundations: foundations.filter((f) => !used.has(f.id)).length,
		digests,
		study: wanted.slice(0, STUDY_PER_RUN),
		/** 次の回に回す、学習カードの依頼の数 */
		studyLeft: Math.max(wanted.length - STUDY_PER_RUN, 0),
		/** 語学の課。書き方は collect/prompts/languages.md */
		languages,
		/** 趣味の話。書き方は collect/prompts/hobby.md */
		hobbies,
		budget: { topics: planned.reduce((n, t) => n + t.topics, 0), charsPerTopic: [600, 900], charsShort: [200, 350], minutes: '12〜16' },
		recentUrls: recentUrls(pages, date),
	};
}

/** 題、要約、タグ、出典、出来事の目印のどれかに、その URL か言葉があるトピック。 */
export function usedBefore(pages, words) {
	const norm = (s) => String(s).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[#?].*$/, '').replace(/\/$/, '');
	return pages
		.filter((p) => ['topic', 'story'].includes(p.data?.level))
		.filter((p) => {
			const text = [p.data.title, p.data.summary, p.data.lookback?.id, p.data.story?.id, ...(p.data.tags ?? []), ...(p.data.sources ?? []).map((s) => norm(s.url))].join('\n').toLowerCase();
			return words.some((w) => text.includes(norm(w)));
		})
		.map((p) => ({ id: p.id, title: p.data.title }));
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
	const { values, positionals } = parseArgs({ allowPositionals: true, options: { part: { type: 'string' }, tasks: { type: 'string' }, used: { type: 'string', multiple: true } } });
	if (values.used) {
		const found = usedBefore(readPages(), values.used);
		console.log(found.length ? found.map((f) => `${f.id}  ${f.title}`).join('\n') : 'まだ取り上げていません');
		process.exit(0);
	}
	const date = positionals[0] ?? todayJst();
	const [part, only] = [Number(values.part ?? 1), values.tasks?.split(',') ?? null];
	if (!Number.isInteger(part) || part < 1 || part > 9 || part > 1 !== !!only) {
		console.error('同じ日に足すときは、--part 2 と --tasks を組で指定してください');
		process.exit(1);
	}
	if (!isDate(date)) {
		console.error('日付は 2026-12-31 の形で指定してください');
		process.exit(1);
	}
	const plan = planFor(date, { tasks: loadTasks(), foundations: loadFoundations(), pages: readPages(), ratings: await readRatings(STACKS), decks: readDecks(STACKS), model: writerModel(), part, only });
	console.log(JSON.stringify(plan, null, 2));
	if (plan.backfilled) console.error(`${date} は過去の日です。collect/prompts/daily.md の「過去の日をあとから作るとき」に従ってください`);
	else if (date !== todayJst()) console.error(`注意: 今日（${todayJst()}）ではない日付です`);
}
