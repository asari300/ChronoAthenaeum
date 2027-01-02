import { inlineMath, splitTex } from '../lib/math.mjs';
import { fullyRated, keyOfFile, splitDays } from '../lib/progress.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { isoWeek, jstDate, previousMonth, weekRange, labelNear } from '../lib/dates.mjs';
import { execFileSync } from 'node:child_process';
import { MAIN, mergeRating, reviewLevel, starsOf } from '../lib/rating-key.mjs';
import { normalizeRating, parseRating, ratingFile, ratingPath, readRatings, readStudy, syncRatings, writeRating, writeStudy } from '../lib/ratings.mjs';
import { loadFoundations, loadTasks, pageId } from '../lib/stacks.mjs';
import { DAILY_TOPICS, planFor as planAt, usedBefore } from '../scripts/plan.mjs';
import { createServer } from '../scripts/serve.mjs';
import { summarize } from '../scripts/summarize-ratings.mjs';
import { bodyProblems, check, checkDecks } from '../scripts/validate.mjs';
import { ankiText, deckPath } from '../lib/cards.mjs';
import { KANA_LANGS, fromIpa, kanaMark, kanaOf, plain } from '../lib/kana.mjs';
import { lessonDeck, lessonProblems, loadSyllabus } from '../lib/lessons.mjs';
import { aboutLinks, areaOf, checkMap, layout, loadOntology, similarPages } from '../lib/map.mjs';
import { ROOT } from '../lib/stacks.mjs';
import { trackOf } from '../lib/tracks.mjs';
import { bare } from '../scripts/ipa.mjs';
import { tally, topicCountries } from '../lib/origin.mjs';
import { byteRange } from '../lib/range.mjs';
import { countWords } from '../lib/words.mjs';

const tasks = loadTasks();
const foundations = loadFoundations();
const KEY = '2026-12-31/llm-news/example';
const dir = () => fs.mkdtemp(path.join(os.tmpdir(), 'stacks-'));

/** 朝の回と同じ時刻に計画したことにする。実際の時計を使うと、試験の日付が過ぎたとたんに「過去の日」になってしまう。 */
const planFor = (date, options) => planAt(date, { now: new Date(`${date}T04:10:00+09:00`), ...options });

test('日付: 年またぎの週と日本時間の区切り', () => {
	assert.equal(isoWeek('2026-12-31'), '2026-w53');
	assert.equal(isoWeek('2027-01-03'), '2026-w53');
	assert.equal(isoWeek('2027-01-04'), '2027-w01');
	assert.deepEqual(weekRange('2026-w53'), { from: '2026-12-28', to: '2027-01-03' });
	assert.throws(() => weekRange('2027-w53'));
	assert.equal(jstDate('2026-12-31T15:00:00Z'), '2027-01-01');
	assert.equal(previousMonth('2027-01-01'), '2026-12');
});

test('計画: 曜日の割り振りと、前回の続きからの期間', () => {
	const ids = (date, pages = []) => planFor(date, { tasks, foundations, pages }).tasks.map((t) => t.id);
	assert.ok(ids('2027-01-04').includes('rumoca')); // 月
	assert.ok(ids('2027-01-07').includes('rumoca')); // 木
	assert.ok(!ids('2027-01-05').includes('rumoca'));
	const perWeek = ['04', '05', '06', '07', '08', '09', '10'].flatMap((d) => ids(`2027-01-${d}`));
	for (const t of tasks.filter((t) => t.schedule.type === 'weekly' && !trackOf(t.id)))
		assert.equal(perWeek.filter((id) => id === t.id).length, t.schedule.days.length, t.id);

	const page = (date, status) => ({ id: `${date}/rumoca`, data: { level: 'task', task: 'rumoca', date, status, checkedUntil: `${date}T00:00:00Z` } });
	const plan = planFor('2027-01-07', { tasks, foundations, pages: [page('2026-12-31', 'ok'), page('2027-01-04', 'failed')] });
	assert.equal(plan.tasks.find((t) => t.id === 'rumoca').since, '2026-12-31T00:00:00.000Z');
});

test('計画: 週と月のまとめは記録があり未作成のときだけ', () => {
	const pages = [{ id: '2026-12-31', data: { level: 'day', date: '2026-12-31' } }];
	const at = (date, extra = []) => planFor(date, { tasks, foundations, pages: [...pages, ...extra] }).digests.map((d) => d.id);
	assert.deepEqual(at('2027-01-01'), ['2026-12']);
	assert.deepEqual(at('2027-01-04'), ['2026-w53', '2026-12']);
	assert.deepEqual(at('2027-01-05', [{ id: 'weekly/2026-w53', data: { level: 'weekly' } }]), ['2026-12']);
});

test('計画: どの曜日も同じ件数になる', () => {
	const day = [{ id: '2026-12-31', data: { level: 'day', date: '2026-12-31' } }];
	for (let d = 4; d <= 17; d++) {
		const date = `2027-01-${String(d).padStart(2, '0')}`;
		const plan = planFor(date, { tasks, foundations, pages: d === 4 ? day : [] });
		const total = plan.tasks.reduce((n, t) => n + t.topics, 0) - plan.shared.reduce((n, g) => n + g.tasks.length - g.topics, 0) + plan.digests.length + Number(plan.deepDive);
		assert.equal(total, DAILY_TOPICS, date);
		assert.equal(plan.deepDive, [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()), date);
	}
});

test('計画: 毎週すべてのテーマを確かめ、LLM と CAE は毎日ある', () => {
	const seen = new Map();
	const day = [{ id: '2027-01-05', data: { level: 'day', date: '2027-01-05' } }]; // 月曜は週のまとめが1件分
	for (let d = 11; d <= 17; d++) {
		const plan = planFor(`2027-01-${d}`, { tasks, foundations, pages: d === 11 ? day : [] });
		for (const t of plan.tasks) seen.set(t.id, (seen.get(t.id) ?? 0) + t.topics);
		assert.ok(plan.tasks.every((t) => t.topics > 0));
		assert.deepEqual(plan.shared.map((g) => [g.tasks.length, g.topics]), [[2, 1]]);
	}
	assert.equal(seen.size, tasks.filter((t) => !trackOf(t.id)).length);
	assert.deepEqual(['llm-news', 'cae-news', 'cv-news', 'minecraft-news'].map((id) => seen.get(id)), [7, 7, 4, 3]);
});

test('過去の出来事: 印、重なり、「無し」の禁止', () => {
	const at = '2027-01-02T00:00:00Z';
	const base = (id, data, date = '2027-01-02') => ({ id, file: `days/2027/${id}/index.md`, body: '', data: { title: 't', summary: 's', model: ['不明'], date, ...data } });
	const source = (url) => ({ title: 't', url, retrieved: at, countries: ['US'] });
	const make = (task, topic = {}, url = 'https://example.com/a', extra = []) => [
		{ ...base('2027-01-02', { level: 'day' }) },
		base('2027-01-02/zig', { level: 'task', task: 'zig', status: 'lookback', checkedUntil: at, ...task }),
		base('2027-01-02/zig/x', { level: 'topic', task: 'zig', section: 'core', impact: 4, impactReason: 'r', certainty: 'confirmed', openness: 'open', sources: [source(url)], lookback: { date: '2024-03', id: 'old-event' }, ...topic }),
		{ ...base('2027-01-02/zig/x/origin', { level: 'origin', task: 'zig', original: { title: 't', url, retrieved: at } }), file: 'days/2027/2027-01-02/zig/x/origin.md' },
		...extra,
	];
	const errors = (...a) => check(make(...a), { tasks, foundations });
	assert.deepEqual(errors({}), []);
	assert.equal(errors({ status: 'ok' }).length, 1);
	assert.equal(errors({}, { lookback: { date: '2027-01-02', id: 'old-event' } }).length, 1);
	assert.equal(errors({}, { impact: 2 }).length, 1);
	const earlier = (over) => [{ ...base('2027-01-01/zig/y', { level: 'topic', task: 'zig', ...over }, '2027-01-01') }];
	const same = (list) => list.filter((e) => /同じ/.test(e)).length;
	assert.equal(same(errors({}, {}, undefined, earlier({ sources: [source('https://example.com/a')] }))), 1);
	assert.equal(same(errors({}, {}, undefined, earlier({ sources: [source('https://example.com/b')], lookback: { date: '2024', id: 'old-event' } }))), 1);
	assert.ok(check(make({}).slice(0, 2).map((p) => (p.data.level === 'task' ? { ...p, data: { ...p.data, status: 'none' } } : p)), { tasks, foundations }).some((e) => /過去の出来事/.test(e)));
	assert.deepEqual(usedBefore(make({}), ['https://www.example.com/a/#x']).map((f) => f.id), ['2027-01-02/zig/x']);
	assert.deepEqual(usedBefore(make({}), ['nothing']), []);
});

test('計画: 同じ日に Part 2 を足す', () => {
	const pages = [{ id: '2026-12-31', data: { level: 'day', date: '2026-12-31' } }];
	const plan = planFor('2026-12-31', { tasks, foundations, pages, part: 2, only: ['python', 'rumoca', 'openmodelica'] });
	assert.deepEqual(plan.tasks.map((t) => [t.id, t.topics]), [['rumoca', 1], ['openmodelica', 1], ['python', 1]]);
	assert.deepEqual([plan.part, plan.digests, plan.deepDive, plan.nextFoundation, plan.shared], [2, [], false, null, []]);
	assert.throws(() => planFor('2026-12-31', { tasks, foundations, pages, part: 2, only: ['nope'] }), /nope/);
});

test('過去の日: 期間、数え方、重なり', () => {
	const now = new Date('2026-12-31T04:00:00Z');
	const today = { id: '2026-12-31', data: { level: 'day', date: '2026-12-31' } };
	const plan = (date, pages = [today], more = {}) => planFor(date, { tasks, foundations, pages, now, ...more });
	const p = plan('2026-12-30', undefined, { ratings: [{ key: KEY, title: '例', study: true }] });
	assert.deepEqual([p.backfilled, p.until, p.digests, p.study, p.nextFoundation, p.deepDive], ['2026-12-31', '2026-12-30T15:00:00.000Z', [], [], null, false]);
	const since = Object.fromEntries(p.tasks.map((t) => [t.id, t.since]));
	assert.equal(since['llm-news'], '2026-12-29T15:00:00.000Z');
	assert.equal(since['cv-news'], '2026-12-28T15:00:00.000Z'); // 水曜の前の担当は月曜
	assert.ok(!('foundations' in since));
	assert.equal(p.budget.topics >= DAILY_TOPICS - 1, true);
	// 毎朝の回でできた日には、あとから作る印を付けない。もう作った過去の日は、続きから作れる
	assert.equal(plan('2026-12-30', [{ id: '2026-12-30', data: { level: 'day', date: '2026-12-30' } }]).backfilled, null);
	const made = { id: '2026-12-27', data: { level: 'day', date: '2026-12-27', backfilled: '2026-12-31' } };
	assert.equal(plan('2026-12-27', [made]).backfilled, '2026-12-31');
	// あとから作った日しか無い週は、朝の回でまとめない
	assert.deepEqual(planFor('2027-01-01', { tasks, foundations, pages: [made, today] }).digests.map((d) => d.id), ['2026-12']);

	const at = '2026-12-31T03:00:00Z';
	const base = (id, data) => ({ id, file: `days/2026/${id}/index.md`, body: '', data: { title: 't', summary: 's', model: ['不明'], date: id.slice(0, 10), ...data } });
	const day = (date, url, { mark, until = at, back } = {}) => [
		base(date, { level: 'day', ...(mark ? { backfilled: mark } : {}) }),
		base(`${date}/zig`, { level: 'task', task: 'zig', status: back ? 'lookback' : 'ok', checkedUntil: until }),
		base(`${date}/zig/x`, { level: 'topic', task: 'zig', section: 'core', impact: 4, impactReason: 'r', certainty: 'confirmed', openness: 'open', sources: [{ title: 't', url, retrieved: at, countries: ['US'] }], ...(back ? { lookback: { date: '2024', id: 'old-event' } } : {}) }),
		base(`${date}/zig/x/origin`, { level: 'origin', task: 'zig', original: { title: 't', url, retrieved: at } }),
	];
	const run = (...days) => check(days.flat(), { tasks, foundations });
	const end = '2026-12-30T15:00:00Z';
	const [a, b] = ['https://example.com/a', 'https://example.com/b'];
	assert.deepEqual(run(day('2026-12-30', a, { mark: '2026-12-31', until: end }), day('2026-12-31', b)), []);
	assert.match(run(day('2026-12-30', a, { mark: '2026-12-31', until: end }), day('2026-12-31', a)).join(), /^[^,]*2026-12-30[^,]*同じ原文[^,]*$/);
	assert.match(run(day('2026-12-30', a, { mark: '2026-12-31' })).join(), /checkedUntil/);
	assert.match(run(day('2026-12-30', a, { mark: '2026-12-30' })).join(), /backfilled/);
	// 同じ過去の出来事は、先の日の記事とも重ねない。知らせるのは、あとに書いたほうだけ
	const clash = run(day('2026-12-30', a, { mark: '2026-12-31', until: end, back: true }), day('2026-12-31', b, { back: true }));
	assert.equal(clash.length, 1);
	assert.match(clash[0], /^days\/2026\/2026-12-30.*同じ出来事/);

	const text = summarize('2026-w53', { tasks, ratings: [], pages: [...day('2026-12-20', a, { mark: '2026-12-31', until: '2026-12-20T15:00:00Z' }), ...day('2026-12-31', b)] });
	assert.match(text, /済 0 \/ 蒐集 1。.*あとから1件作り、うち0件/);
	assert.doesNotMatch(text.split('まだ採点していないもの')[1], /2026-12-20/);
});

test('計画: 学習の印が付き、カードがまだ無いものだけを出す', () => {
	const ratings = [{ key: KEY, title: '例', comment: '式の意味', study: true }, { key: '2026-12-31/cv-news/b', title: '別', study: false }];
	const at = (decks) => planFor('2027-01-01', { tasks, foundations, pages: [], ratings, decks }).study.map((s) => s.key);
	assert.deepEqual(at([]), [KEY]);
	assert.deepEqual(at([{ data: { key: KEY } }]), []);
	// 未知度が高いほど基礎の問題が増える。あとで上げたら、足りない分だけ足す
	const plan = (unfamiliar, decks = [], study = true) => planFor('2027-01-01', { tasks, foundations, pages: [], decks, ratings: [{ key: KEY, title: '例', comment: '', study, stars: { unfamiliar } }] }).study.map((s) => [s.action, s.basics]);
	assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => plan(n)[0][1]), [0, 0, 0, 4, 7, 10]);
	const made = (n) => [{ data: { key: KEY, cards: [...Array(n).fill({ level: 'basic' }), {}] } }];
	assert.deepEqual([plan(5, made(4)), plan(4, made(7)), plan(3, made(7)), plan(5, made(0), false), plan(5, [], false)], [[['add-basics', 6]], [], [], [['add-basics', 10]], []]);
});

const deck = {
	schema: 1, key: KEY, title: '例', field: '熱力学', source: '架空の教科書', created: '2027-01-01T00:00:00Z',
	cards: [{ id: 'ideal-gas', text: '理想気体の式で $V$ は {{blank}} を表す。', answer: '体積', wrong: ['電圧', '速度', '粘度'], explanation: '記号の意味は "分野" で変わる。a < b', formula: 'pV = nRT', symbols: [{ symbol: 'V', en: 'Volume', ja: '体積', unit: 'm³' }] }],
};

test('計画: 学習カードは、頼まれた順に1回5件まで', () => {
	const ratings = [7, 3, 5, 1, 6, 2, 4].map((n) => ({ key: `2026-12-31/llm-news/t${n}`, title: '例', comment: '', study: true, stars: {}, changedAt: { study: `2026-12-31T0${n}:00:00.000Z` } }));
	const plan = planFor('2027-01-01', { tasks, foundations, pages: [], ratings });
	assert.deepEqual([plan.study.map((s) => s.key.at(-1)).join(''), plan.studyLeft], ['12345', 2]);
});

test('学習カード: 基礎から学ぶ分野では、未知度に関わらず基礎の問題がある', () => {
	const page = (task, section, tags = []) => ({ id: `2026-12-31/${task}/a`, data: { level: 'topic', date: '2026-12-31', task, section, tags } });
	const count = (p, unfamiliar) => planFor('2027-01-01', { tasks, foundations, pages: [p], ratings: [{ key: p.id, title: '例', comment: '', study: true, stars: unfamiliar === undefined ? {} : { unfamiliar } }] }).study[0].basics;
	for (const p of [page('cv-news', 'paper'), page('physical-ai', 'sim'), page('foundations', 'math'), page('foundations', 'multiphysics'), page('cae-news', 'cfd'), page('precice'), page('python', 'core', ['数学'])])
		assert.deepEqual([undefined, 0, 1, 3, 5].map((n) => count(p, n)), [10, 10, 4, 6, 10], p.id);
	for (const p of [page('llm-news', 'paper'), page('foundations', 'it'), page('cae-news', 'modelica'), page('rumoca')]) assert.deepEqual([undefined, 1, 5].map((n) => count(p, n)), [0, 0, 10], p.id);
});

test('学習カード: 検査', () => {
	const pages = [{ id: KEY }];
	const run = (patch, card = {}) => checkDecks([{ file: deckPath(KEY), data: { ...deck, ...patch, cards: [{ ...deck.cards[0], ...card }] } }], pages).length;
	assert.equal(run({}), 0);
	assert.equal(run({ field: undefined }), 1);
	assert.equal(run({}, { wrong: ['体積', '速度', '粘度'] }), 1);
	assert.equal(run({}, { symbols: [] }), 1);
	assert.equal(run({}, { text: '穴が無い' }), 1);
	assert.equal(run({}, { formula: '\\frac{a' }), 1);
});

test('学習カード: 基礎の問題は出典つきで先に並び、すでにあるカードは変えられない', () => {
	const pages = [{ id: KEY, data: {} }];
	const source = { title: '架空の用語集', url: 'https://example.com/terms', retrieved: '2027-01-01T00:00:00Z' };
	const basic = { ...deck.cards[0], id: 'pressure', level: 'basic', text: '圧力の単位は {{blank}} である。', answer: 'Pa', wrong: ['J', 'W', 'K'], source };
	const run = (next, before) => checkDecks([{ file: deckPath(KEY), data: next }], pages, () => before);
	const more = { ...deck, cards: [basic, deck.cards[0]] };
	assert.deepEqual(run(more, deck), []);
	assert.equal(run({ ...deck, cards: [deck.cards[0], basic] }).length, 1);
	assert.equal(run({ ...deck, cards: [{ ...basic, source: undefined }, deck.cards[0]] }).length, 1);
	assert.equal(run({ ...deck, cards: [basic] }, deck).length, 1);
	assert.equal(run({ ...deck, cards: [{ ...deck.cards[0], answer: '容積' }] }, deck).length, 1);
	assert.deepEqual(run({ ...deck, cards: [{ ...deck.cards[0], explanation: '直した' }] }, deck), []);
	assert.deepEqual(run({ ...deck, cards: [basic], retired: ['ideal-gas'] }, deck), []);
	// 足す前と後で、今あるカードの行は1文字も変わらない。基礎が先に並ぶ
	const [before, after] = [ankiText([deck]), ankiText([more])].map((t) => t.trimEnd().split('\n').slice(6));
	assert.equal(after.length, 2);
	assert.equal(after[1], before[0]);
	assert.match(after[0], /圧力[\s\S]*架空の用語集[\s\S]*基礎"$/);
});

test('学習カード: Anki のデータは4列で、書き出すたびに同じ', () => {
	const text = ankiText([deck]);
	assert.equal(text, ankiText([deck]));
	const row = text.split('\n').filter((l) => l && !l.startsWith('#'));
	assert.equal(row.length, 1);
	assert.equal(row[0].split('\t').length, 4);
	assert.match(row[0], /分野: 熱力学/);
	assert.match(row[0], /出典: 架空の教科書/);
	assert.match(row[0], /Volume｜体積/);
	assert.match(row[0], /a &lt; b/);
});

test('採点: 形の検査、保存、古い上書きの拒否', async () => {
	const d = await dir();
	assert.throws(() => normalizeRating({ key: '../x', stars: 3 }));
	assert.throws(() => normalizeRating({ key: KEY, stars: 6 }));
	assert.equal(ratingPath(KEY), 'ratings/items/2026/2026-12-31__llm-news__example.md');
	await writeRating(d, { key: KEY, stars: 4, comment: '良い', updatedAt: '2026-12-31T02:00:00Z' });
	await writeRating(d, { key: KEY, stars: 1, updatedAt: '2026-12-31T01:00:00Z' });
	const [r] = await readRatings(d);
	assert.equal(starsOf(r), 4);
	assert.equal(r.comment, '良い');
});

test('採点: frontmatter とコメントの往復', () => {
	for (const comment of ['', '一行', '複数\n\n---\nの行: "引用"', '- 箇条書き\n# 見出し']) {
		const r = normalizeRating({ key: KEY, title: 'コロン: と "引用符" と #', impact: 3, stars: 2, study: true, comment, updatedAt: '2026-12-31T02:00:00Z' });
		assert.deepEqual(parseRating(ratingFile(r)), r);
	}
	assert.match(ratingFile(normalizeRating({ key: KEY, stars: { interest: 5, taste: 2 } })), /^---\nkey: .*\n[\s\S]*\nstars: { interest: 5, taste: 2 }\n/);
});

test('採点: 前の形を失わずに読み、軸ごとに新しいほうを残す', () => {
	const old = parseRating('---\nkey: "2026-12-31/llm-news/example"\ntitle: "例"\nimpact: 3\nstars: 4\nstudy: true\nupdatedAt: "2026-12-31T02:00:00.000Z"\n---\n\n前のコメント\n');
	assert.deepEqual([old.stars, old.study, old.comment, old.impact], [{ [MAIN]: 4 }, true, '前のコメント', 3]);
	const at = (t, change) => normalizeRating({ key: KEY, title: '例', ...change, updatedAt: `2026-12-31T0${t}:00:00Z` });
	// 日ごとのページの1回押しは、ほかの軸、コメント、学習の印を消さない
	const phone = at(4, { stars: { interest: 1 } });
	const laptop = at(3, { stars: { importance: 5, taste: 2 }, comment: '後のコメント' });
	const [x, y] = [mergeRating(mergeRating(old, phone), laptop), mergeRating(laptop, mergeRating(phone, old))];
	assert.deepEqual(x, y);
	assert.deepEqual([x.stars, x.study, x.comment, x.impact], [{ interest: 1, importance: 5, taste: 2 }, true, '後のコメント', 3]);
	assert.deepEqual(parseRating(ratingFile(x)), x);
	// 古い画面から届く前の形（コメント無し）でも消えない。取り消しと、コメントを消すことはできる
	assert.equal(mergeRating(x, normalizeRating({ key: KEY, stars: 3, comment: '', study: false, updatedAt: '2026-12-31T05:00:00Z' })).comment, '後のコメント');
	const cleared = mergeRating(x, normalizeRating({ key: KEY, stars: { interest: 0 }, comment: '', changedAt: { interest: '2026-12-31T06:00:00Z', comment: '2026-12-31T06:00:00Z' } }));
	assert.deepEqual([starsOf(cleared), starsOf(cleared, 'importance'), cleared.comment], [0, 5, '']);
	// 時計の進んだ端末が、いつまでも勝たない
	assert.equal(normalizeRating({ key: KEY, stars: { interest: 1 }, updatedAt: '2099-01-01T00:00:00Z' }, new Date('2026-12-31T00:00:00Z')).updatedAt, '2026-12-31T00:00:00.000Z');
	assert.throws(() => normalizeRating({ key: KEY, stars: { interest: 6 } }));
	assert.throws(() => normalizeRating({ key: KEY, stars: { __proto__x: 1 } }));
});

test('採点: 2台で同じ記事を採点しても衝突せず、新しいほうが残る', async () => {
	const d = await dir();
	const git = (cwd, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
	const setup = (name) => {
		git(d, 'clone', '-q', 'origin.git', name);
		for (const [k, v] of [['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]) git(path.join(d, name), 'config', k, v);
		return path.join(d, name);
	};
	git(d, 'init', '-q', '--bare', '--object-format=sha256', '-b', 'main', 'origin.git');
	const a = setup('a');
	await fs.writeFile(path.join(a, 'README.md'), 'x');
	git(a, 'add', '.');
	git(a, 'commit', '-qm', 'first');
	git(a, 'push', '-q', 'origin', 'HEAD:main');
	const b = setup('b');

	const other = '2026-12-31/cv-news/other';
	await writeRating(a, { key: KEY, stars: 2, comment: '先', updatedAt: '2026-12-31T01:00:00Z' });
	await writeRating(a, { key: KEY, stars: { taste: 4 }, updatedAt: '2026-12-31T01:30:00Z' });
	await writeRating(b, { key: KEY, stars: 5, comment: '後', updatedAt: '2026-12-31T02:00:00Z' });
	await writeRating(b, { key: other, stars: 3, updatedAt: '2026-12-31T02:00:00Z' });
	// 朝の収集が、間に記事を送る
	const card = (step, at) => ({ step, due: '2027-01-03', at });
	await writeStudy(a, { [KEY]: { x: card(1, '2026-12-31T02:00:00.000Z'), y: card(0, '2026-12-31T01:00:00.000Z') } });
	await writeStudy(b, { [KEY]: { x: card(-1, '2026-12-31T01:00:00.000Z'), y: card(2, '2026-12-31T02:00:00.000Z') } });
	await syncRatings(a);
	await fs.writeFile(path.join(a, 'article.md'), '記事');
	git(a, 'add', 'article.md');
	git(a, 'commit', '-qm', '収集');
	git(a, 'push', '-q', 'origin', 'HEAD:main');
	assert.equal(await syncRatings(b), true);
	assert.equal(await syncRatings(a), false);
	for (const dir of [a, b]) assert.deepEqual(Object.values((await readStudy(dir))[KEY]).map((c) => c.step), [1, 2]);
	for (const at of [a, b]) {
		const got = Object.fromEntries((await readRatings(at)).map((r) => [r.key, [starsOf(r), starsOf(r, 'taste'), r.comment]]));
		assert.deepEqual(got, { [KEY]: [5, 4, '後'], [other]: [3, 0, ''] });
		assert.equal(await fs.readFile(path.join(at, 'article.md'), 'utf8'), '記事');
	}
	// 採点以外の変更があるときは、勝手に捨てずに止まる
	await fs.writeFile(path.join(b, 'README.md'), '書きかけ');
	await assert.rejects(syncRatings(b), /README\.md/);
	assert.equal(await fs.readFile(path.join(b, 'README.md'), 'utf8'), '書きかけ');
});

test('サーバー: 保存でき、よそのサイトとフォルダの外は拒む', async () => {
	const d = await dir();
	const dist = path.join(d, 'dist');
	await fs.mkdir(dist);
	await fs.writeFile(path.join(dist, 'index.html'), 'top');
	await fs.writeFile(path.join(d, 'secret.txt'), 'secret');
	const server = createServer({ dist, stacksDir: d });
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const { port } = server.address();
	const base = `http://127.0.0.1:${port}`;
	const put = (headers) =>
		fetch(`${base}/api/ratings`, { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ key: KEY, stars: 5 }) });
	try {
		assert.equal((await put({ origin: base })).status, 200);
		assert.equal((await put({ origin: 'https://evil.example' })).status, 403);
		assert.equal((await put({})).status, 403);
		assert.equal((await put({ origin: base, 'content-type': 'text/plain' })).status, 415);
		assert.equal((await (await fetch(`${base}/api/ratings`)).json()).ratings[0].stars.interest, 5);
		assert.equal(await (await fetch(`${base}/`)).text(), 'top');
		assert.notEqual(await (await fetch(`${base}/..%2fsecret.txt`)).text(), 'secret');
	} finally {
		server.close();
	}
});

test('集計: 平均、未採点、コメントの無害化、所見の維持', () => {
	const ratings = [
		{ key: KEY, task: 'llm-news', stars: { interest: 4, importance: 2 }, impact: 3, comment: '表 | と <b>HTML</b> [x](javascript:1)', title: '例', updatedAt: '2026-12-31T03:00:00Z' },
		{ key: '2026-12-20/llm-news/old', task: 'llm-news', stars: { interest: 1 }, comment: '', title: '前の週', updatedAt: '2026-12-20T03:00:00Z' },
	];
	const topic = (id, title) => ({ id, data: { level: 'topic', date: id.slice(0, 10), title } });
	const text = summarize('2026-w53', { ratings, tasks, pages: [topic(KEY, '例'), topic('2026-12-31/cv-news/other', '別の例')], commentary: '残す文' });
	assert.match(text, /済 1 \/ 蒐集 2。この週に付けた☆の平均は、関心度 4\.0（1件）、重要度 2\.0（1件）。/);
	assert.match(text, /残す文/);
	assert.doesNotMatch(text, /前の週/);
	assert.deepEqual(bodyProblems(text.split('---\n').slice(2).join('---\n')), []);
});

test('検査: 危ない本文と、許諾の無い全文転載を止める', () => {
	assert.deepEqual(bodyProblems('文章 `<b>` と a < b と\n```html\n<script>\n```\n<https://example.com>'), []);
	assert.equal(bodyProblems('<script>alert(1)</script>').length, 1);
	assert.equal(bodyProblems('[x](javascript:alert(1))').length, 1);
	assert.equal(bodyProblems('![x](https://example.com/a.png)').length, 1);

	const at = '2026-12-31T00:00:00Z';
	const src = { title: 't', url: 'https://example.com/a', retrieved: at };
	const cited = { ...src, countries: ['JP', 'INT'] };
	const base = { date: '2026-12-31', title: 't', summary: 's', model: ['Gemini/Neon'] };
	const file = (id, data, body = '') => ({ file: `days/2026/${id}.md`, id, data, body });
	const pages = [
		file('2026-12-31', { level: 'day', ...base }),
		file('2026-12-31/llm-news', { level: 'task', task: 'llm-news', status: 'ok', checkedUntil: at, ...base }),
		file(KEY, { level: 'topic', task: 'llm-news', section: 'model', impact: 3, impactReason: 'r', certainty: 'confirmed', openness: 'open', sources: [cited], ...base }),
		file(`${KEY}/origin`, { level: 'origin', task: 'llm-news', date: '2026-12-31', title: 't', model: ['不明'], original: { ...src, license: 'CC BY 4.0', fulltext: false } }),
	];
	assert.deepEqual(check(pages, { tasks, foundations }), []);
	const change = (i, patch) => check(pages.map((p, n) => (n === i ? { ...p, data: { ...p.data, ...patch } } : p)), { tasks, foundations });
	assert.equal(change(3, { original: { ...src, license: '© Example', fulltext: true } }).length, 1);
	assert.equal(change(2, { section: 'nope' }).length, 1);
	assert.equal(change(2, { sources: [src] }).length, 1); // 国が無い
	assert.equal(change(2, { model: undefined }).length, 1);
	assert.equal(change(2, { model: ['Claude'] }).length, 1);
	assert.equal(change(2, { head: [{ tag: 'script', content: 'x' }] }).length, 1);
	assert.equal(change(2, { sources: [{ ...cited, url: 'http://example.com/a' }] }).length > 0, true);
});

test('動画: 一部だけの取り寄せ', () => {
	assert.deepEqual(byteRange('bytes=0-1', 100), { start: 0, end: 1 });
	assert.deepEqual(byteRange('bytes=90-', 100), { start: 90, end: 99 });
	assert.deepEqual(byteRange('bytes=-10', 100), { start: 90, end: 99 });
	assert.deepEqual(byteRange('bytes=50-500', 100), { start: 50, end: 99 });
	assert.equal(byteRange('bytes=100-', 100), null);
	assert.equal(byteRange(null, 100), undefined);
	assert.equal(byteRange('bytes=0-1,5-6', 100), undefined);
});

test('統計: 未採点を分け、二次情報の国は数えない', () => {
	const rows = tally([{ key: 'a', g: ['x'] }, { key: 'b', g: ['x', 'y'] }, { key: 'c', g: ['x'] }], [{ key: 'a', stars: { interest: 1, taste: 2 } }, { key: 'b', stars: { interest: 5 } }], (t) => t.g.map((id) => ({ id, label: id })));
	assert.deepEqual(rows.map((r) => [r.id, r.total, r.unrated, r.sum, r.average]), [['x', 3, 1, 6, 3], ['y', 1, 0, 5, 5]]);
	assert.deepEqual(topicCountries([{ countries: ['JP'] }, { countries: ['US'], kind: 'secondary' }]), ['JP']);
	assert.deepEqual(topicCountries([{ countries: ['不明'] }]), ['不明']);
});

test('言葉: 続く名詞を1語にし、英数字の語を割らない', async () => {
	const words = Object.fromEntries(await countWords('短絡熱抵抗を直した。OpenFOAM v2612 と `code` と $x^2$ と https://example.com/abc'));
	assert.equal(words['短絡熱抵抗'], 1);
	assert.equal(words['OpenFOAM'], 1);
	assert.equal(words['example.com'], undefined);
});

test('定義: ID の重複が無い', () => {
	for (const list of [tasks, foundations]) assert.equal(new Set(list.map((x) => x.id)).size, list.length);
	assert.equal(pageId('days/2026/2026-12-31/llm-news/example/origin.md'), `${KEY}/origin`);
	assert.equal(pageId('days/2026/2026-12-31/index.md'), '2026-12-31');
});

const lang = tasks.find((t) => t.id === 'lang-de');
const lessonPage = (date = '2027-01-04', over = {}) => {
	const id = `${date}/lang-de/gender`;
	const word = (text, ja, ipa) => ({ text, ja, ipa, kind: '名詞（男性）', source: 'https://example.com/d' });
	return {
		id, file: `days/2027/${id}/index.md`, body: '本文',
		data: {
			level: 'lesson', title: '名詞の性', date, task: 'lang-de', model: ['不明'], summary: 's',
			sources: [{ title: '架空の辞書', url: 'https://example.com/d', retrieved: '2027-01-04T00:00:00Z', countries: ['DE'] }],
			lesson: {
				unit: 'gender-articles', number: 1,
				words: [word('Hund', '犬', '/hʊnt/'), word('Tisch', '机', '/tɪʃ/'), word('Mann', '男の人', '/man/'), word('Baum', '木', '/baʊ̯m/'), word('Ball', 'ボール', '/bal/')],
				sentences: [{ text: 'Der Hund ist groß.', ja: 'その犬は大きい。', ipa: '/deːɐ̯ hʊnt ɪst ɡʁoːs/', source: '作例', blank: 'Der', wrong: ['Die', 'Das', 'Den'], mistranslations: ['その犬は小さい。', '犬がいる。', 'その犬は大きくない。'] }],
				...over,
			},
		},
	};
};

test('語学: 週の割り当てと、文法の順番', () => {
	const week = Array.from({ length: 7 }, (_, i) => planFor(`2027-01-${String(4 + i).padStart(2, '0')}`, { tasks, foundations, pages: [] }));
	const others = week.map((p) => p.languages.map((l) => l.id).filter((id) => id !== 'lang-en'));
	assert.ok(week.every((p) => p.languages.some((l) => l.id === 'lang-en') && p.hobbies.some((h) => h.id === 'hobby-scp')));
	assert.deepEqual(others.map((l) => l.length), [1, 1, 2, 1, 1, 1, 1]); // 2言語は水曜だけ
	assert.equal(new Set(others.flat()).size, 8);
	assert.ok(others.every((l) => !(l.includes('lang-el') && l.includes('lang-grc'))));
	assert.deepEqual(week.map((p) => p.hobbies.length), [2, 2, 2, 2, 2, 2, 2]);
	// 技術のニュースには混ざらず、過去の日と Part 2 では出ない
	assert.ok(week.every((p) => p.tasks.every((t) => !trackOf(t.id))));
	const past = planFor('2026-12-28', { tasks, foundations, pages: [], now: new Date('2026-12-31T04:00:00Z') });
	assert.deepEqual([past.languages, past.hobbies], [[], []]);

	for (const t of tasks.filter((t) => t.language)) {
		const { units } = loadSyllabus(ROOT, t.id);
		assert.ok(units.length >= 45 && units.every((u) => /^[a-z0-9-]+$/.test(u.id) && u.title && u.points), t.id);
		assert.equal(new Set(units.map((u) => u.id)).size, units.length, t.id);
	}
	const at = (date, id, pages, ratings = []) => planFor(date, { tasks, foundations, pages, ratings }).languages.find((l) => l.id === id);
	assert.equal(at('2027-01-04', 'lang-de', []).unit.id, 'alphabet-sounds');
	const first = lessonPage('2027-01-04', { unit: 'alphabet-sounds' });
	const low = [{ key: first.id, stars: { understanding: 2 } }];
	const next = at('2027-01-11', 'lang-de', [first], low);
	assert.deepEqual([next.unit.id, next.number, next.known.length, next.weak.length], ['greetings-sein', 2, 5, 1]);
	assert.equal(at('2027-01-11', 'lang-de', [first], [{ key: first.id, stars: { understanding: 4 } }]).weak.length, 0);
	// 英語は1つの単元に2日
	const en = (n) => Array.from({ length: n }, (_, i) => ({ id: `2027-01-0${i + 1}/lang-en/x`, data: { level: 'lesson', task: 'lang-en', date: `2027-01-0${i + 1}`, lesson: { unit: 'be-present', words: [] } } }));
	assert.deepEqual([1, 2].map((n) => at('2027-01-04', 'lang-en', en(n)).unit).map((u) => [u.id, u.turn]), [['be-present', 2], ['be-negative-question', 1]]);
});

test('語学: 課から問題を作り、理解度が低いほど多く出す', () => {
	const page = lessonPage();
	const made = lessonDeck(page.id, page.data, lang);
	assert.deepEqual(checkDecks([{ file: page.file, data: made }], [page], undefined, false), []);
	const count = (stars) => made.cards.filter((c) => c.rank <= reviewLevel({ stars: { understanding: stars } })).length;
	assert.deepEqual([0, 1, 2, 3, 4, 5].map(count), [6, 17, 12, 11, 6, 1]);
	assert.equal(made.cards[0].text, '{{blank}} Hund ist groß.\n（その犬は大きい。）');
	assert.deepEqual(lessonDeck(page.id, page.data, lang), made); // いつ組み立てても同じ
	const text = ankiText([made]);
	assert.match(text, /黄昏蒐集館::ドイツ語/);
	assert.match(text, /フント と発音するのは/);
	assert.doesNotMatch(text, /hʊnt/); // 英語と日本語のほかは、発音記号を出さない

	const problems = (over) => lessonProblems(lessonPage(undefined, over).data, lang, loadSyllabus(ROOT, 'lang-de'));
	const { words, sentences } = page.data.lesson;
	assert.deepEqual(problems({}), []);
	const w = (over) => ({ words: [{ ...words[0], ...over }, ...words.slice(1)] });
	const s = (over) => ({ sentences: [{ ...sentences[0], ...over }] });
	for (const bad of [{ unit: 'nope' }, w({ ja: '机' }), w({ source: 'https://example.com/other' }), w({ ipa: 'hʊnt' }), w({ ipa: "/'hʊnt/" }), w({ ipa: '/tag/' }), w({ text: '犬' }), w({ kana: 'ふんと' }), w({ ipa: '/hʊǂt/' }), s({ blank: 'Dem' }), s({ wrong: ['Der', 'Das', 'Den'] }), s({ source: 'https://example.com/none' })])
		assert.equal(problems(bad).length, 1, JSON.stringify(bad));
	assert.equal(bare('/ˈtaɪɚd/', 'lang-en'), bare('taɪɚd', 'lang-en'));
	assert.notEqual(bare('/lóɡos/', 'lang-grc'), bare('loɣos', 'lang-grc'));
});

test('語学: 発音記号からカタカナを作る', () => {
	const cases = {
		tr: { '/ɟyzel/': 'ギュゼル', '/cyt͡ʃyc/': 'キュチュキュ', '/daː/': 'ダー', '/øzel/': 'オゼル', '/kɯʃ souk/': 'クシュ ソウク' },
		el: { '/kaliˈmeɾa/': 'カリ**メ**ラ', '/eˈðo/': 'エ**ゾ**', '/ˈmatça/': '**マ**ティア', '/ˈoçi/': '**オ**ヒ', '/ʝaˈti/': 'ヤ**ティ**' },
		grc: { '/psyːkʰɛ̌ː/': 'プスュー**ケー**', '/lóɡos/': '**ロ**ゴス' },
		fr: { '/bɔ̃ʒuʁ/': 'ボンジュル', '/ty/': 'テュ', '/nɥi/': 'ニュイ', '/mwa/': 'モワ', '/yn/': 'ユヌ', '/fij/': 'フィーユ', '/avɛk/': 'アヴェック' },
		de: { '/ʃøːn/': 'シェーン', '/ɪç/': 'イヒ', '/bax/': 'バッハ', '/buːx/': 'ブーフ', '/ˈfaːtɐ/': '**ファー**ター', '/hiːɐ̯/': 'ヒーア', '/dɔʏ̯tʃ/': 'ドイチュ' },
		es: { '/ʎaˈmaɾ/': 'リャ**マ**ル', '/ˈpero/': '**ペ**ッロ', '/ˈpeɾo/': '**ペ**ロ', '/ˈbweno/': 'ブ**エ**ノ' },
		ru: { '[məɫɐˈko]': 'マラ**コ**', '[nʲet]': 'ニェト', '[mɨ]': 'ムィ', '[dʲenʲ]': 'ジェニ', '[prʲɪˈvʲet]': 'プリ**ヴィエ**ト' },
	};
	assert.deepEqual(Object.keys(cases).sort(), [...KANA_LANGS].sort());
	for (const [lang, list] of Object.entries(cases)) for (const [ipa, kana] of Object.entries(list)) assert.equal(kanaMark(fromIpa(ipa, lang)), kana, `${lang} ${ipa}`);
	assert.equal(kanaOf({ ipa: '/bɪt/' }, 'en'), null);
	assert.deepEqual(kanaOf({ ipa: '/eˈðo/', kana: 'エド' }, 'el'), [{ k: 'エド', strong: false }]); // 手で直したものが勝つ
	assert.equal(plain(kanaOf({ ipa: '/eˈðo/', kana: 'エゾ' }, 'el')), 'エゾ');
	assert.throws(() => fromIpa('/ǂa/', 'de'), /カタカナにできない/);

	// 同じカナになる語は、発音から選ぶ問題の誤答に出さない
	const tr = tasks.find((t) => t.id === 'lang-tr');
	const w = (text, ja, ipa) => ({ text, ja, ipa, kind: '名詞', source: 'https://example.com/d' });
	const deck = (words) => lessonDeck('2027-01-01/lang-tr/x', { title: 't', sources: [{ title: '架空の辞書', url: 'https://example.com/d', retrieved: '2027-01-01T00:00:00Z' }], lesson: { words, sentences: [] } }, tr);
	const list = [w('kış', '冬', '/kɯʃ/'), w('kuş', '鳥', '/kuʃ/'), w('göl', '湖', '/ɟøl/'), w('ev', '家', '/ev/'), w('ay', '月', '/aj/')];
	const asked = (words) => deck(words).cards.find((c) => c.id === 'w1c');
	assert.deepEqual([asked(list).text, asked(list).wrong.includes('kuş')], ['クシュ と発音するのは {{blank}}', false]);
	assert.equal(asked(list.slice(0, 4)).text, 'クシュ（/kɯʃ/） と発音するのは {{blank}}');
});

test('語学と趣味: 置き場所、くり返し、利用条件', () => {
	const day = (date) => ({ id: date, file: `days/2027/${date}/index.md`, body: '', data: { level: 'day', title: 't', model: ['不明'], date, summary: 's' } });
	const task = (date, id, over = {}) => ({ id: `${date}/${id}`, file: `days/2027/${date}/${id}/index.md`, body: '', data: { level: 'task', title: 't', model: ['不明'], date, task: id, summary: 's', status: 'ok', checkedUntil: `${date}T00:00:00Z`, ...over } });
	const run = (...pages) => check(pages.flat(), { tasks, foundations });
	const lesson = (date, over) => [day(date), task(date, 'lang-de'), lessonPage(date, over)];
	assert.deepEqual(run(lesson('2027-01-04')), []);
	assert.match(run(lesson('2027-01-04'), lesson('2027-01-11')).join(), /教えた語です: Hund/);
	assert.match(run(day('2027-01-04'), task('2027-01-04', 'lang-de', { status: 'lookback' }), lessonPage()).join(), /ok か failed/);

	const story = (date, over = {}, original = {}) => {
		const url = 'https://example.com/scp';
		const at = `${date}T00:00:00Z`;
		const base = { title: 't', model: ['不明'], date, task: 'hobby-scp' };
		return [day(date), task(date, 'hobby-scp'),
			{ id: `${date}/hobby-scp/a`, file: `days/2027/${date}/hobby-scp/a/index.md`, body: '', data: { ...base, level: 'story', summary: 's', story: { id: 'scp-0', nature: 'fiction' }, sources: [{ title: 't', url, retrieved: at, countries: ['INT'] }], ...over } },
			{ id: `${date}/hobby-scp/a/origin`, file: `days/2027/${date}/hobby-scp/a/origin.md`, body: '', data: { ...base, level: 'origin', original: { title: 't', url, retrieved: at, authors: '架空', license: 'CC BY-SA 3.0', licenseUrl: 'https://example.com/by-sa', ...original } } }];
	};
	assert.deepEqual(run(story('2027-01-04')), []);
	assert.match(run(story('2027-01-04'), story('2027-01-05')).join(), /同じ話/);
	assert.match(run(story('2027-01-04', {}, { licenseUrl: undefined })).join(), /利用条件/);
	assert.match(run(story('2027-01-04', { story: { id: 'scp-0', nature: 'myth' } })).join(), /nature/);
	assert.match(run(story('2027-01-04', { level: 'topic' })).join(), /level: story/);

	// 済 / 蒐集 には入れず、別に出す
	const pages = [...lesson('2027-01-04'), ...story('2027-01-05')];
	const ratings = [{ key: pages[2].id, title: '名詞の性', stars: { understanding: 2 }, comment: '', updatedAt: '2027-01-05T00:00:00Z' }];
	const text = summarize('2027-w01', { tasks, ratings, pages });
	assert.match(text, /済 0 \/ 蒐集 0/);
	assert.match(text, /## 語学\n\nこの週の課は1件です。理解度の平均は 2\.0（1件）/);
	assert.match(text, /## 趣味\n\nこの週の記事は1件です。/);
});

test('オントロジーマップ: 点と線の検査、記事とのつながり、文章の近さ', () => {
	const src = { title: '出典', url: 'https://example.com/a' };
	const node = (id, extra = {}) => ({ file: 'map/nodes/x.yaml', data: { id, type: 'figure', ja: id, field: 'ケルト神話', note: '説明です。', source: src, ...extra } });
	const line = (to, rel = 'role') => ({ rel, to, status: 'disputed', note: '根拠です。', sources: [src] });
	const good = [node('lugh', { ja: 'ルー', names: ['Lugh'], links: [line('sun-deity')] }), node('sun-deity', { type: 'motif', ja: '太陽神' })];
	assert.deepEqual(checkMap(good).errors, []);
	const bad = (list, re) => assert.ok(checkMap(list).errors.some((e) => re.test(e)), String(re));
	bad([node('a', { links: [line('nowhere')] })], /nowhere がありません/);
	bad([...good, node('alone')], /線が1本もありません/);
	bad([...good, node('lugh', { links: [line('sun-deity')] })], /同じ id/);
	bad([node('a', { links: [line('b', 'parallel_to')] }), node('b', { links: [line('a', 'parallel_to')] })], /2本あります/);
	bad([node('a', { links: [{ ...line('b'), sources: [] }] }), node('b')], /sources/);
	assert.ok(checkMap(good, [{ file: 'x.md', data: { about: ['nope'] } }]).errors.length === 1);

	const { nodes } = checkMap(good);
	const got = aboutLinks(nodes, [{ id: 'p', title: '太陽神をめぐる話', tags: ['lugh'], about: [] }, { id: 'q', title: 'Lughnasadh', tags: [] }]);
	assert.deepEqual(got.map((x) => [x.page, x.node, x.by]), [['p', 'lugh', 'tag'], ['p', 'sun-deity', 'text']]);
	assert.equal(areaOf('ケルト神話', loadOntology()), 'myth');

	const docs = [['a', [['竜', 3], ['剣', 1]]], ['b', [['竜', 2], ['剣', 2]]], ['c', [['格子', 3], ['流体', 1]]], ['d', [['格子', 1]]]].map(([id, words]) => ({ id, words }));
	const near = similarPages(docs);
	assert.equal(near[0][0][0], 'b');
	assert.ok(!near[0].some(([id]) => id === 'c'));
	const xy = () => layout([{ area: 'myth' }, { area: 'ai' }, { area: 'myth' }], [[0, 2]], { myth: {}, ai: {} });
	assert.deepEqual(xy(), xy());
	assert.ok(xy().flat().every(Number.isFinite));
});

test('採点が終わった日: 技術のトピックすべてに4つの軸がそろったときだけ', () => {
	const all = { interest: 3, importance: 2, taste: 1, unfamiliar: 5 };
	const [a, b, c] = ['2026-12-30/llm-news/a', '2026-12-30/python/b', '2026-12-29/llm-news/c'];
	const days = { '2026-12-29': [c], '2026-12-30': [a, b], '2026-12-28': [] };
	const split = (r) => splitDays(days, (k) => r[k] && { key: k, stars: r[k] });
	assert.deepEqual(split({}), { done: [], open: ['2026-12-30', '2026-12-29', '2026-12-28'] }); // トピックの無い日は終わりにしない
	assert.deepEqual(split({ [a]: all }).done, []);
	assert.deepEqual(split({ [a]: all, [b]: { interest: 5 } }).done, []); // 関心度だけでは終わらない
	assert.deepEqual(split({ [a]: all, [b]: { ...all, taste: 0 } }).done, []); // 取り消した軸
	assert.deepEqual(split({ [a]: all, [b]: all, [c]: all }), { done: ['2026-12-30', '2026-12-29'], open: ['2026-12-28'] });
	assert.ok(fullyRated('2027-01-01/lang-en/x', { stars: { understanding: 1 } }));
	assert.equal(keyOfFile('2026/2026-12-30__llm-news__a.md'), a);
	assert.equal(keyOfFile('.gitkeep'), undefined);
	assert.deepEqual([labelNear('2026-12-30', '2026-12-31'), labelNear('2026-12-30', '2027-01-01')], ['12月30日（水）', '2026年12月30日（水）']);
});

test('長い式は、外側の演算子の前で折り返せる', () => {
	assert.deepEqual(splitTex('a + b = c').map((p) => p.trim()), ['a', '+ b', '= c']);
	// 括弧、分数、絶対値、\left…\right の中と、符号の前では切らない
	for (const tex of ['(a + b)', '\\frac{a + b}{c}', '|a - b|', '\\left[a + b\\right]', '-x', 'u^+ 1']) assert.equal(splitTex(tex).length, 1, tex);
	assert.deepEqual(splitTex('x = -y').map((p) => p.trim()), ['x', '= -y']);
	assert.ok(!inlineMath('a + b').includes('</span> <span')); // 短い式はそのまま
	const long = inlineMath('\\text{伸び} = \\text{元のモデルが書式で失った分} + \\text{共通の素直な聞き方での伸び}');
	assert.equal(long.split('</span> <span').length, 3);
	assert.equal(long.match(/form="infix"/g).length, 2);
	assert.ok(inlineMath('\\mathrm{abcdefghijklmnopqrstuvwxyzabcdefghij}').includes('cs-wide'));
});
