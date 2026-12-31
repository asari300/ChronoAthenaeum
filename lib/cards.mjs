// 学習カード。WanderersStacks の cards/ にある YAML を、出題ページと Anki 用データの両方に使う。
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { inline, mathml } from './math.mjs';
import { KEY } from './rating-key.mjs';

export const BLANK = '［＿＿］';
export const deckPath = (key) => `cards/${key.slice(0, 4)}/${key.replaceAll('/', '__')}.yaml`;

/** @param {typeof import('astro/zod').z} z */
export function deckSchema(z) {
	const text = z.string().min(1);
	return z
		.object({
			schema: z.literal(1),
			key: z.string().regex(KEY),
			title: text,
			/** 出題ページに出す分野。多義語を取り違えないために、必ず書く */
			field: text,
			/** 出題ページに出す出典名 */
			source: text,
			/** 誤りが見つかって取り下げたカードの id。取り下げるときだけ書く */
			retired: z.array(z.string()).default([]),
			created: z.string().datetime({ offset: true }),
			/** Anki のデッキ名。語学では言語ごとに1つにまとめる */
			group: text.optional(),
			cards: z
				.array(
					z
						.object({
							id: z.string().regex(/^[a-z0-9-]+$/),
							/** basic = 前提の用語や記号。いつも先に並べる */
							level: z.enum(['basic', 'main']).default('main'),
							/** 基礎の問題の出典。トピックの出典とは別に、読んで確かめたページを書く */
							source: z.object({ title: text, url: z.string().regex(/^https:\/\/[^\s<>"']+$/), retrieved: z.string().datetime({ offset: true }) }).strict().optional(),
							/** ここから3つは、語学の課から作ったカードだけ（lib/lessons.mjs） */
							rank: z.number().int().min(0).max(4).optional(),
							/** 選択肢の言語 */
							lang: z.string().optional(),
							/** 出典の名前 */
							from: text.optional(),
							/** この問題だけ分野が違うとき */
							field: text.optional(),
							/** 穴の場所を {{blank}} と書いた文 */
							text: text.refine((t) => t.split('{{blank}}').length === 2, '{{blank}} を1つだけ入れてください'),
							answer: text,
							wrong: z.array(text).length(3),
							explanation: text,
							/** 公式があるとき。TeX で書く */
							formula: text.optional(),
							/** 各記号の意味。例: { symbol: V, en: Volume, ja: 体積 } */
							symbols: z.array(z.object({ symbol: text, en: text, ja: text, unit: z.string().optional() }).strict()).default([]),
						})
						.strict()
						.refine((c) => new Set([c.answer, ...c.wrong]).size === 4, '選択肢が重複しています')
						.refine((c) => c.level !== 'basic' || c.source, '基礎の問題には source が必要です')
						.refine((c) => !c.formula || c.symbols.length > 0, 'formula があるときは symbols も書いてください'),
				)
				.min(1),
		})
		.strict()
		.refine((d) => new Set(d.cards.map((c) => c.id)).size === d.cards.length, 'カードの id が重複しています')
		.refine((d) => d.cards.findLastIndex((c) => c.level === 'basic') < (d.cards.findIndex((c) => c.level !== 'basic') + 1 || Infinity), '基礎の問題は、トピックの問題より前に並べてください');
}

function read(file) {
	try {
		return { data: parse(fs.readFileSync(file, 'utf8')) };
	} catch (error) {
		return { error: error.message.split('\n')[0] };
	}
}

export function readDecks(stacksDir) {
	const root = path.join(stacksDir, 'cards');
	if (!fs.existsSync(root)) return [];
	return fs
		.readdirSync(root, { recursive: true })
		.map(String)
		.filter((f) => f.endsWith('.yaml'))
		.sort()
		.map((f) => ({ file: path.posix.join('cards', f.replaceAll('\\', '/')), ...read(path.join(root, f)) }));
}

export const basicCount = (deck) => deck?.cards?.filter((c) => c.level === 'basic').length ?? 0;

/**
 * すでにあるカードを変えていないか。id か表の文が変わると、サイトと Anki の学習の記録が切れる。
 * 解説、公式、記号は直してよい。
 */
export function brokenCards(before, after) {
	const front = (deck, c) => JSON.stringify([deck.title, c.field ?? deck.field, c.source?.title ?? c.from ?? deck.source, c.text, c.answer, [...c.wrong].sort()]);
	return (before?.cards ?? []).filter((old) => {
		const now = after.cards.find((c) => c.id === old.id);
		return now ? front(before, old) !== front(after, now) : !after.retired?.includes(old.id);
	}).map((c) => c.id);
}

/** 数式の書き間違いを見つけるために、すべての文を一度組み立てる。 */
export function renderCard(deck, card, target = 'site') {
	const put = (s) => inline(s, target);
	const blank = target === 'anki' ? BLANK : '<span class="cs-blank" role="img" aria-label="空欄"></span>';
	return {
		id: card.id,
		basic: card.level === 'basic',
		field: card.field ?? deck.field,
		rank: card.rank,
		lang: card.lang,
		source: put(card.source?.title ?? card.from ?? deck.source),
		url: card.source?.url,
		question: put(card.text).replace('{{blank}}', blank),
		answer: put(card.answer),
		wrong: card.wrong.map(put),
		explanation: put(card.explanation),
		formula: card.formula && (target === 'anki' ? put(`$${card.formula}$`) : mathml(card.formula, true)),
		symbols: (card.symbols ?? []).map((s) => ({ symbol: put(`$${s.symbol}$`), en: put(s.en), ja: put(s.ja), unit: s.unit && put(s.unit) })),
	};
}

/** 同じカードはいつも同じ並びにする（書き出すたびに Anki 側の表面が変わらないように）。 */
export function seeded(list, seed, text = (x) => x) {
	const rank = (s) => {
		let h = 2166136261;
		for (const c of seed + text(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
		return h >>> 0;
	};
	return [...list].sort((a, b) => rank(a) - rank(b));
}

/**
 * Anki の「テキストファイルの読み込み」用データ。
 * 形式: https://docs.ankiweb.net/importing/text-files.html（ヘッダは 2.1.54 以降）
 * 1列目＝表、2列目＝裏。同じ表のカードは、読み直すと裏が更新され、学習の記録は残る。
 */
export function ankiText(decks) {
	const quote = (s) => `"${s.replaceAll('"', '""').replace(/[\r\n]+/g, ' ')}"`;
	const lines = ['#separator:tab', '#html:true', '#notetype:Basic', '#columns:Front\tBack\tDeck\tTags', '#deck column:3', '#tags column:4'];
	for (const deck of decks) {
		const [date, task] = deck.key.split('/');
		for (const raw of deck.cards) {
			const c = renderCard(deck, raw, 'anki');
			const choices = seeded([c.answer, ...c.wrong], `${deck.key}/${c.id}`);
			const letter = 'ABCD'[choices.indexOf(c.answer)];
			const front =
				`<div style="font-size:.8em;opacity:.75">分野: ${c.field}<br>出典: ${c.source}</div><hr>` +
				`<p>${c.question}</p><ol type="A" style="text-align:left">${choices.map((x) => `<li>${x}</li>`).join('')}</ol>`;
			const back =
				`<p><b>${letter}. ${c.answer}</b></p>` +
				(c.formula ? `<p>${c.formula}</p>` : '') +
				(c.symbols.length ? `<p style="text-align:left">${c.symbols.map((s) => `${s.symbol} = ${s.en}｜${s.ja}${s.unit ? `（${s.unit}）` : ''}`).join('<br>')}</p>` : '') +
				`<p style="text-align:left">${c.explanation}</p>` +
				(c.url ? `<p style="font-size:.8em"><a href="${c.url.replaceAll('&', '&amp;')}">${c.source}</a></p>` : '');
			lines.push([front, back, `黄昏蒐集館::${(deck.group ?? deck.title).replaceAll('::', ' ')}`, `chrono ${task} ${date}${c.basic ? ' 基礎' : ''}`].map(quote).join('\t'));
		}
	}
	return `${lines.join('\n')}\n`;
}
