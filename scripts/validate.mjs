// 蒐集物の検査。形、URL、取得日時、全文転載の許諾、埋め込み HTML を確かめる。
//   node scripts/validate.mjs
import { readDeep } from '../lib/deep.mjs';
import path from 'node:path';
import { z } from 'astro/zod';
import { weekRange } from '../lib/dates.mjs';
import { deckPath, deckSchema, readDecks, renderCard } from '../lib/cards.mjs';
import { mathml } from '../lib/math.mjs';
import { readRatings } from '../lib/ratings.mjs';
import { readingChars } from '../lib/reading.mjs';
import { FULLTEXT_LICENSES, stackFields } from '../lib/schema.mjs';
import { STACKS, loadFoundations, loadTasks, readPages } from '../lib/stacks.mjs';

const REQUIRED = {
	day: ['title', 'model', 'date', 'summary'],
	task: ['title', 'model', 'date', 'task', 'summary', 'status'],
	topic: ['title', 'model', 'date', 'task', 'summary', 'impact', 'impactReason', 'certainty', 'openness', 'sources'],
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
		const expected = /^\d{4}-/.test(parts[0]) ? ['day', 'task', 'topic', 'origin'][parts.length - 1] : parts[0];
		if (d.level !== expected) fail(`置き場所からは level: ${expected} のはずです`);
		if (['day', 'task', 'topic', 'origin'].includes(d.level)) {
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
				if (d.level === 'topic' && (allowed.length ? !allowed.includes(d.section) : d.section))
					fail(allowed.length ? `section は ${allowed.join(' / ')} のどれかです` : 'このタスクに section はありません');
			}
		}
		if (d.level === 'task') {
			const topics = pages.filter((p) => p.id.startsWith(`${page.id}/`) && p.data?.level === 'topic');
			if (d.status === 'ok' && !topics.length) fail('status: ok ですがトピックがありません');
			if (d.status !== 'ok' && topics.length) fail(`status: ${d.status} ですがトピックがあります`);
			if (d.status !== 'failed' && !d.checkedUntil) fail('checkedUntil が必要です');
		}
		if (d.level === 'topic') {
			if (!/^[a-z0-9-]{1,100}$/.test(parts[2])) fail('トピック名は英小文字・数字・ハイフンだけです');
			if (!byId.has(`${page.id}/origin`)) fail('origin.md がありません');
			if (d.certainty === 'confirmed' && !d.sources.some((s) => s.kind === 'primary'))
				fail('confirmed には一次情報（kind: primary）が必要です');
			if (d.task === 'foundations' && !foundationIds.has(d.foundationId))
				fail('foundationId は collect/foundations.yaml のどれかです');
		}
		if (d.level === 'origin' && d.original) {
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

export function checkDecks(decks, pages) {
	const schema = deckSchema(z);
	return decks.flatMap(({ file, data, error }) => {
		if (error) return [`${file}: YAML を読めません: ${error}`];
		const parsed = schema.safeParse(data);
		if (!parsed.success) return parsed.error.issues.map((i) => `${file}: ${i.path.join('.')}: ${i.message}`);
		const errors = [];
		if (file !== deckPath(data.key)) errors.push(`${file}: ファイル名は ${deckPath(data.key)} にしてください`);
		if (!pages.some((p) => p.id === data.key)) errors.push(`${file}: 対象のトピックがありません`);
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

if (import.meta.url === `file://${process.argv[1]}`) {
	const pages = readPages();
	const decks = readDecks(STACKS);
	const errors = [...check(pages, { tasks: loadTasks(), foundations: loadFoundations() }), ...checkDecks(decks, pages)];
	try {
		await readRatings(STACKS);
	} catch (error) {
		errors.push(`ratings/items: ${error.message}`);
	}
	const deep = readDeep(STACKS);
	for (const d of deep) {
		if (d.error) errors.push(`deep: ${d.key}: ${d.error}`);
		if (!pages.some((p) => p.id === d.key && p.data.level === 'topic')) errors.push(`deep: ${d.key}: 元のトピックがありません`);
	}
	if (errors.length) {
		console.error(`${errors.length} 件の問題があります\n- ${errors.join('\n- ')}`);
		process.exit(1);
	}
	const count = (level) => pages.filter((p) => p.data.level === level).length;
	console.log(
		pages.length
			? `検査に通りました: ${path.basename(STACKS)} 日 ${count('day')}・タスク ${count('task')}・トピック ${count('topic')}・原文 ${count('origin')}・学習カード ${decks.length}・動くスライド ${deep.length}`
			: '蒐集物がまだありません。git submodule update --init を実行しましたか？',
	);
	const latest = pages.filter((p) => p.data.level === 'day').at(-1)?.data.date;
	if (latest) {
		const read = pages.filter((p) => p.data.date === latest && p.data.level !== 'origin');
		const chars = read.map((p) => ({ id: p.id, n: readingChars(p.body) }));
		const total = chars.reduce((a, b) => a + b.n, 0);
		console.log(`${latest} の読む量: 約${Math.round(total / 500)}分（${total}字）`);
		for (const c of chars.filter((c) => c.id.split('/').length === 3)) console.log(`  ${c.n}字 ${c.id}`);
	}
}
