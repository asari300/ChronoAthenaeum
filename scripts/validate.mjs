// 蒐集物の検査。形、URL、取得日時、全文転載の許諾、埋め込み HTML を確かめる。
//   node scripts/validate.mjs [YYYY-MM-DD]   日付を付けると、その日の読む量を出す（無ければ最新の日）
import { readDeep } from '../lib/deep.mjs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { z } from 'astro/zod';
import { parse } from 'yaml';
import { backfilledDays } from '../lib/backfill.mjs';
import { addDays, dayStart, weekRange } from '../lib/dates.mjs';
import { brokenCards, deckPath, deckSchema, readDecks, renderCard } from '../lib/cards.mjs';
import { mathml } from '../lib/math.mjs';
import { checkMap, readNodes } from '../lib/map.mjs';
import { lessonDecks, lessonProblems, loadSyllabus } from '../lib/lessons.mjs';
import { readRatings, readStudy } from '../lib/ratings.mjs';
import { groupId, readingChars, readingMinutes } from '../lib/reading.mjs';
import { FULLTEXT_LICENSES, NO_EMPTY_FROM, stackFields } from '../lib/schema.mjs';
import { ITEM_LEVELS, TRACKS, trackOf } from '../lib/tracks.mjs';
import { ROOT, STACKS, loadFoundations, loadTasks, pageId, parsePage, readPages } from '../lib/stacks.mjs';

const REQUIRED = {
	day: ['title', 'model', 'date', 'summary'],
	task: ['title', 'model', 'date', 'task', 'summary', 'status'],
	topic: ['title', 'model', 'date', 'task', 'summary', 'impact', 'impactReason', 'certainty', 'openness', 'sources'],
	lesson: ['title', 'model', 'date', 'task', 'summary', 'lesson', 'sources'],
	story: ['title', 'model', 'date', 'task', 'summary', 'story', 'sources'],
	origin: ['title', 'model', 'date', 'task', 'original'],
	weekly: ['title', 'model', 'summary', 'period'],
	monthly: ['title', 'model', 'summary', 'period'],
	ratings: ['title', 'summary', 'period'],
};

export function check(pages, { tasks, foundations }) {
	const errors = [];
	const schema = stackFields(z).extend({ title: z.string().min(1) }).strict(); // 知らない項目（head など）は通さない
	const byId = new Map(pages.map((p) => [p.id, p]));
	const taskIds = new Map(tasks.map((t) => [t.id, t]));
	const foundationIds = new Set(foundations.map((f) => f.id));
	const syllabuses = new Map();
	const syllabus = (id) => syllabuses.get(id) ?? syllabuses.set(id, loadSyllabus(ROOT, id)).get(id);
	const backfilled = backfilledDays(pages);
	/** 実際に書いた日。あとから作った日は、日付より後になる */
	const written = (d) => backfilled.get(d.date) ?? d.date;
	/** 重なりは、あとに書いたほうだけを直す */
	const before = (other, d) => written(other) < written(d) || (written(other) === written(d) && (!backfilled.has(other.date) || backfilled.has(d.date)));

	for (const page of pages) {
		const fail = (message) => errors.push(`${page.file}: ${message}`);
		if (page.error) { fail(`frontmatter を読めません: ${page.error}`); continue; }
		if (!page.data) { fail('frontmatter がありません'); continue; }
		const parsed = schema.safeParse(page.data);
		if (!parsed.success) {
			for (const issue of parsed.error.issues) fail(`${issue.path.join('.')}: ${issue.message}`);
			continue;
		}
		const d = parsed.data;
		for (const field of REQUIRED[d.level]) {
			const value = d[field];
			if (value === undefined || value === '' || (Array.isArray(value) && !value.length)) fail(`${field} が必要です`);
		}

		const parts = page.id.split('/');
		const expected = /^\d{4}-/.test(parts[0]) ? ['day', 'task', trackOf(page.id)?.level ?? 'topic', 'origin'][parts.length - 1] : parts[0];
		if (d.level !== expected) fail(`置き場所からは level: ${expected} のはずです`);
		if (['day', 'task', 'origin', ...ITEM_LEVELS].includes(d.level)) {
			if (d.date !== parts[0]) fail('date がフォルダの日付と違います');
			if (!page.file.startsWith(`days/${parts[0].slice(0, 4)}/`)) fail('年のフォルダが日付と違います');
			for (let i = 1; i < parts.length; i++) {
				const parent = parts.slice(0, i).join('/');
				if (!byId.has(parent)) fail(`親のページ ${parent} がありません`);
			}
		}
		if (d.level !== 'day' && parts[1] && /^\d{4}-/.test(parts[0])) {
			const task = taskIds.get(parts[1]);
			if (!task) fail(`collect/tasks.yaml に無いタスクです: ${parts[1]}`);
			else {
				if (d.task !== parts[1]) fail('task がフォルダ名と違います');
				const allowed = (task.sections ?? []).map((s) => s.id);
				if (ITEM_LEVELS.includes(d.level) && (allowed.length ? !allowed.includes(d.section) : d.section))
					fail(allowed.length ? `section は ${allowed.join(' / ')} のどれかです` : 'このタスクに section はありません');
			}
		}
		if (d.backfilled && (d.level !== 'day' || d.backfilled <= d.date)) fail('backfilled は、過去の日の index.md だけに、書いた日を書きます');
		if (d.part && d.level !== 'task') fail('part を書けるのはテーマの index.md だけです');
		if (d.level === 'task') {
			const topics = pages.filter((p) => p.id.startsWith(`${page.id}/`) && ITEM_LEVELS.includes(p.data?.level));
			if (trackOf(page.id) && (d.part || !['ok', 'failed'].includes(d.status) || topics.length > 1)) fail('語学と趣味は、1回に1件です。status は ok か failed で、part は書きません');
			const back = topics.filter((t) => t.data.lookback).length;
			if (d.status === 'ok' && topics.length === back) fail('status: ok ですが新しいトピックがありません。過去の出来事だけなら lookback です');
			if (d.status === 'lookback' && (topics.length !== 1 || back !== 1)) fail('status: lookback のトピックは、lookback を書いた1件だけです');
			if (back > 1) fail('過去の出来事は、1つのテーマに1件までです');
			if (d.status === 'none' && (d.date >= NO_EMPTY_FROM || d.part || backfilled.has(d.date))) fail('動きが無いときは、過去の出来事を1件取り上げて status: lookback にしてください');
			if (['none', 'failed'].includes(d.status) && topics.length) fail(`status: ${d.status} ですがトピックがあります`);
			if (backfilled.has(d.date) && d.checkedUntil && Date.parse(d.checkedUntil) > Date.parse(dayStart(addDays(d.date, 1)))) fail('過去の日の checkedUntil は、その日の終わり（plan の until）までです');
			if (d.status !== 'failed' && !d.checkedUntil) fail('checkedUntil が必要です');
		}
		if (d.lookback && d.level !== 'topic') fail('lookback を書けるのはトピックだけです');
		if (d.level === 'topic' && d.lookback) {
			if (d.lookback.date >= d.date.slice(0, d.lookback.date.length)) fail('lookback.date は、この日より前の日付です');
			if ((d.impact ?? 0) < 3) fail('過去の出来事は、影響度3以上のものだけです');
			const urls = new Set(d.sources.map((s) => s.url));
			for (const other of pages) {
				if (other === page || other.data?.level !== 'topic' || !before(other.data, d)) continue;
				if (other.data.lookback?.id === d.lookback.id) fail(`同じ出来事を取り上げています: ${other.id}`);
				const same = (other.data.sources ?? []).find((s) => urls.has(s.url));
				if (same) fail(`同じ出典をすでに使っています: ${other.id}（${same.url}）`);
			}
		}
		if (ITEM_LEVELS.includes(d.level)) {
			if (!/^[a-z0-9-]{1,100}$/.test(parts[2])) fail('トピック名は英小文字・数字・ハイフンだけです');
			if (d.level !== 'lesson' && !byId.has(`${page.id}/origin`)) fail('origin.md がありません');
			if ((d.lesson && d.level !== 'lesson') || (d.story && d.level !== 'story')) fail('lesson は語学の課、story は趣味の話だけに書きます');
		}
		if (d.level === 'lesson' && d.lesson && taskIds.get(d.task)?.language) {
			const task = taskIds.get(d.task);
			for (const problem of lessonProblems(d, task, syllabus(d.task))) fail(problem);
			for (const other of pages) {
				if (other.data?.level !== 'lesson' || other.data.task !== d.task || other.data.date >= d.date) continue;
				const again = d.lesson.words.filter((w) => other.data.lesson?.words?.some((o) => o.text === w.text)).map((w) => w.text);
				if (again.length) fail(`前の課（${other.id}）で教えた語です: ${again.join('、')}`);
			}
		}
		if (d.level === 'story' && d.story) {
			const nature = taskIds.get(d.task)?.nature ?? [];
			if (!nature.includes(d.story.nature)) fail(`story.nature は ${nature.join(' / ')} のどれかです`);
			for (const other of pages) if (other !== page && other.data?.story?.id === d.story.id && other.data.date <= d.date) fail(`同じ話を取り上げています: ${other.id}`);
			const { original } = byId.get(`${page.id}/origin`)?.data ?? {};
			if (d.story.nature === 'fiction' && original && (!original.authors || !original.licenseUrl)) fail('創作では、origin.md に作者（authors）と利用条件のリンク（licenseUrl）が必要です');
		}
		if (d.level === 'topic') {
			if (d.certainty === 'confirmed' && !d.sources.some((s) => s.kind === 'primary'))
				fail('confirmed には一次情報（kind: primary）が必要です');
			if (d.task === 'foundations' && !foundationIds.has(d.foundationId))
				fail('foundationId は collect/foundations.yaml のどれかです');
		}
		if (d.level === 'origin' && d.original) {
			if (backfilled.has(d.date))
				for (const other of pages)
					if (other !== page && other.data?.level === 'origin' && other.data.original?.url === d.original.url && before(other.data, d)) fail(`同じ原文をすでに取り上げています: ${other.id}`);
			const topic = byId.get(parts.slice(0, 3).join('/'));
			if (!topic?.data?.sources?.some((s) => s.url === d.original.url)) fail('original.url がトピックの sources にありません');
			if (d.original.fulltext && (!FULLTEXT_LICENSES.test(d.original.license) || !d.original.licenseUrl))
				fail('全文を載せられるのは、許諾が明らかで licenseUrl があるときだけです');
		}
		if (d.level === 'weekly' || d.level === 'ratings') {
			const range = weekRange(parts[1]);
			if (d.period && (d.period.from !== range.from || d.period.to !== range.to)) fail('period が週と合いません');
		}
		for (const problem of bodyProblems(page.body)) fail(problem);
	}
	return errors;
}

/** @param before 送る前の版（git の HEAD）のカード。無ければ undefined */
export function checkDecks(decks, pages, before = () => undefined, named = true) {
	const schema = deckSchema(z);
	return decks.flatMap(({ file, data, error }) => {
		if (error) return [`${file}: YAML を読めません: ${error}`];
		const parsed = schema.safeParse(data);
		if (!parsed.success) return parsed.error.issues.map((i) => `${file}: ${i.path.join('.')}: ${i.message}`);
		const errors = [];
		if (named && file !== deckPath(data.key)) errors.push(`${file}: ファイル名は ${deckPath(data.key)} にしてください`);
		if (!pages.some((p) => p.id === data.key)) errors.push(`${file}: 対象のトピックがありません`);
		for (const id of brokenCards(before(file), parsed.data)) errors.push(`${file}: ${id}: すでにあるカードの id と表の文は変えられません（学習の記録が切れます）。誤りなら retired に id を書いて取り下げ、別の id で作り直してください`);
		for (const card of parsed.data.cards) {
			try {
				renderCard(parsed.data, card);
			} catch (error) {
				errors.push(`${file}: ${card.id}: 数式を読めません: ${error.message}`);
			}
		}
		return errors;
	});
}

/** 集めた文章がサイトの中で動く部品を持ち込まないようにする。 */
export function bodyProblems(body) {
	const problems = [];
	const text = body
		.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\s*$/gm, '')
		.replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, '')
		.replace(/<!-- commentary:(start|end) -->/g, '');
	if (/<[a-z!/?]/i.test(text.replace(/<https?:\/\/[^\s<>]+>/g, ''))) problems.push('本文に HTML は書けません');
	if (/(\]\(|\]:\s*)\s*<?\s*(javascript|data|vbscript|file):/i.test(text)) problems.push('使えない種類のリンクがあります');
	if (/!\[/.test(text)) problems.push('外部の画像は埋め込まず、原文へのリンクにしてください');
	for (const m of text.matchAll(/\$\$([\s\S]+?)\$\$|(?<![\\$])\$(?!\s)([^$\n]+?)(?<!\s)\$/g)) {
		try {
			mathml(m[1] ?? m[2]);
		} catch (error) {
			problems.push(`数式を読めません: ${error.message}`);
		}
	}
	if (/^# /m.test(text)) problems.push('見出しは ## から始めてください（# は title が使います）');
	return problems;
}

/** 最後にコミットした版。git が無い所や、新しいファイルでは undefined */
function lastCommit(file, read) {
	try {
		return read(execFileSync('git', ['show', `HEAD:${file}`], { cwd: STACKS, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
	} catch {
		return undefined;
	}
}
const committed = (file) => lastCommit(file, parse);
/** 新しい課が増えても重くならないよう、手元で変えたファイルだけを比べる。 */
const changed = (() => {
	try {
		return new Set(execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--name-only', 'HEAD'], { cwd: STACKS, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n'));
	} catch {
		return new Set();
	}
})();
const committedPage = (file) => (changed.has(file) ? lastCommit(file, (text) => ({ ...parsePage(text), file, id: pageId(file) })) : undefined);

if (import.meta.url === `file://${process.argv[1]}`) {
	const pages = readPages();
	const [decks, tasks] = [readDecks(STACKS), loadTasks()];
	const errors = check(pages, { tasks, foundations: loadFoundations() });
	errors.push(...checkDecks(decks, pages, committed));
	// 語学の課は、形が正しいときだけカードにして、同じ検査を通す。
	if (!errors.length) errors.push(...checkDecks(lessonDecks(pages, tasks), pages, (file) => lessonDecks([committedPage(file)].filter(Boolean), tasks)[0]?.data, false));
	try {
		await readRatings(STACKS);
	} catch (error) {
		errors.push(`ratings/items: ${error.message}`);
	}
	try {
		await readStudy(STACKS);
	} catch (error) {
		errors.push(error.message);
	}
	const deep = readDeep(STACKS);
	for (const d of deep) {
		if (d.error) errors.push(`deep: ${d.key}: ${d.error}`);
		if (!pages.some((p) => p.id === d.key && p.data.level === 'topic')) errors.push(`deep: ${d.key}: 元のトピックがありません`);
	}
	errors.push(...checkMap(readNodes(), pages).errors);
	if (errors.length) {
		console.error(`${errors.length} 件の問題があります\n- ${errors.join('\n- ')}`);
		process.exit(1);
	}
	const count = (level) => pages.filter((p) => p.data.level === level).length;
	console.log(
		pages.length
			? `検査に通りました: ${path.basename(STACKS)} 日 ${count('day')}・タスク ${count('task')}・トピック ${count('topic')}・語学 ${count('lesson')}・趣味 ${count('story')}・原文 ${count('origin')}・学習カード ${decks.length}・動くスライド ${deep.length}`
			: '蒐集物がまだありません。git submodule update --init を実行しましたか？',
	);
	const latest = process.argv[2] ?? pages.filter((p) => p.data.level === 'day').at(-1)?.data.date;
	if (latest) {
		const read = pages.filter((p) => p.data.date === latest && p.data.level !== 'origin');
		const partOf = (id) => read.find((p) => p.id === id.split('/').slice(0, 2).join('/'))?.data.part ?? 1;
		const groups = Map.groupBy(read, (p) => groupId(p.id, partOf(p.id)));
		for (const [group, list] of groups) {
			const name = group === 'news' ? '' : ` ${TRACKS.find((t) => t.id === group)?.label ?? group}`;
			console.log(`${latest}${name} の読む量: 約${Math.round(readingMinutes(list))}分（本文 ${list.reduce((n, p) => n + readingChars(p.body), 0)}字）`);
			for (const p of list.filter((p) => p.id.split('/').length === 3)) console.log(`  ${readingChars(p.body)}字 ${p.id}`);
		}
	}
}
