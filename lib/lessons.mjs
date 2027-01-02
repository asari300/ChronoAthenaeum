// 語学の課。frontmatter の単語と文から、出題を機械的に組み立てる（問題を別に書かない）。
// 文法の順番は collect/languages/<テーマ>.yaml。
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { seeded } from './cards.mjs';
import { KANA_LANGS, fromIpa, kanaMark, kanaOf } from './kana.mjs';
import { starsOf } from './rating-key.mjs';

/** 自分で作った例文の source に書く値 */
export const MADE = '作例';

/** @returns {{ days: number, units: { id: string, title: string, points: string }[] }} */
export function loadSyllabus(root, task) {
	const { days = 1, units } = parse(fs.readFileSync(path.join(root, 'collect/languages', `${task}.yaml`), 'utf8'));
	return { days, units: units.map((u) => { const [id, title, points] = u.split(' | '); return { id, title, points }; }) };
}

/**
 * 次に進む単元。すでに書いた課の数で決まる。どの単元も終わっていれば null。
 * @param lessons その言語の、これまでの課の frontmatter
 */
export function nextUnit({ days, units }, lessons) {
	const done = (id) => lessons.filter((l) => l.lesson.unit === id).length;
	const unit = units.find((u) => done(u.id) < days);
	return unit ? { ...unit, turn: done(unit.id) + 1, of: days } : null;
}

/** 理解度が低い（☆1か☆2）課。次の課の例文で、もう一度使う。 */
export const weakLessons = (lessons, ratings) =>
	lessons.filter(({ id }) => [1, 2].includes(starsOf(ratings.find((r) => r.key === id), 'understanding'))).slice(-3);

/**
 * 課から学習カードを作る。rank は出す順の段階で、理解度の☆が少ないほど、後ろの段階まで出す（lib/rating-key.mjs の REVIEW）。
 *   0 文の穴埋め  1 単語の意味  2 意味から単語  3 文の訳  4 発音から単語
 * id は並びの番号で決まるので、書いたあとの課では、単語と文の順番を変えない。
 */
export function lessonDeck(key, data, task) {
	const { words, sentences } = data.lesson;
	const lang = task.language.code;
	const titleOf = (url) => (url === MADE ? '作例（自分で作った文）' : (data.sources.find((s) => s.url === url)?.title ?? url));
	/** ほかの単語から3つ。同じ品詞を先に選ぶ。いつ組み立てても同じになる。 */
	const others = (word, field, pool = words) => {
		const rest = seeded(pool.filter((w) => w !== word), `${key}/${word.text}`, (w) => w.text);
		return [...rest.filter((w) => w.kind === word.kind), ...rest.filter((w) => w.kind !== word.kind)].slice(0, 3).map((w) => w[field]);
	};
	/** 発音。英語と日本語のほかはカタカナで、強い所を太字にする */
	const sound = (x) => { const kana = kanaOf(x, lang); return kana ? kanaMark(kana) : x.ipa; };
	/** 発音から選ぶ問題では、同じカナになる語を誤答に入れない（答えが2つになる）。3つ残らなければ、発音記号を添える */
	const heard = (w) => {
		const pool = words.filter((o) => o === w || sound(o).replaceAll('*', '') !== sound(w).replaceAll('*', ''));
		return pool.length > 3 ? [sound(w), pool] : [`${sound(w)}（${w.ipa}）`, words];
	};
	const word = (w) => `**${w.text}** ${sound(w)} ${w.kind}${w.reading && lang === 'ja' ? `、${w.reading}` : ''}。${w.ja}${w.note ? `。${w.note}` : ''}`;
	const sentence = (s) => `**${s.text}** ${sound(s)}\n${s.ja}${s.note ? `\n${s.note}` : ''}`;
	const card = (id, rank, text, answer, wrong, explanation, url, foreign = false) =>
		({ id, rank, text, answer, wrong, explanation, field: `${task.label}（${data.title}）`, from: titleOf(url), ...(foreign ? { lang } : {}) });
	const cards = [
		...sentences.map((s, i) => card(`s${i + 1}a`, 0, `${s.text.replace(s.blank, () => '{{blank}}')}\n（${s.ja}）`, s.blank, s.wrong, sentence(s), s.source, true)),
		...words.map((w, i) => card(`w${i + 1}a`, 1, `**${w.text}** の意味は {{blank}}`, w.ja, others(w, 'ja'), word(w), w.source)),
		...words.map((w, i) => card(`w${i + 1}b`, 2, `「${w.ja}」にあたる${task.label}は {{blank}}`, w.text, others(w, 'text'), word(w), w.source, true)),
		...sentences.map((s, i) => card(`s${i + 1}b`, 3, `**${s.text}** の意味は {{blank}}`, s.ja, s.mistranslations, sentence(s), s.source)),
		...words.map((w, i) => { const [said, pool] = heard(w); return card(`w${i + 1}c`, 4, `${said} と発音するのは {{blank}}`, w.text, others(w, 'text', pool), word(w), w.source, true); }),
	];
	return { schema: 1, key, title: data.title, field: task.label, source: data.sources[0].title, created: data.sources[0].retrieved, group: task.label, cards };
}

/** 課のページをカードにしたもの。readDecks と同じ形で返す。 */
export const lessonDecks = (pages, tasks) =>
	pages
		.filter((p) => p.data?.level === 'lesson' && p.data.lesson && tasks.some((t) => t.id === p.data.task))
		.map((p) => ({ file: p.file, data: lessonDeck(p.id, p.data, tasks.find((t) => t.id === p.data.task)) }));

/** その言語の文字で書かれているか */
const SCRIPT = { Latin: /\p{Script=Latin}/u, Greek: /\p{Script=Greek}/u, Cyrillic: /\p{Script=Cyrillic}/u, Japanese: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u };

/** 課の中身の検査。形は lib/schema.mjs で確かめてある。 */
export function lessonProblems(data, task, syllabus) {
	const { words, sentences, unit } = data.lesson;
	const problems = [];
	const urls = new Set(data.sources.map((s) => s.url));
	if (unit !== 'review' && !syllabus.units.some((u) => u.id === unit)) problems.push(`lesson.unit は collect/languages/${data.task}.yaml のどれかです（全部終わったあとは review）`);
	for (const field of ['text', 'ja', 'ipa']) {
		const seen = words.map((w) => w[field]);
		if (new Set(seen).size !== seen.length) problems.push(`words の ${field} が重なっています（四択の答えが2つになります）`);
	}
	for (const w of words) if (!urls.has(w.source)) problems.push(`${w.text}: source は sources にある URL です`);
	for (const s of sentences) {
		if (s.source !== MADE && !urls.has(s.source)) problems.push(`「${s.text}」: source は「${MADE}」か、sources にある URL です`);
		if (s.text.split(s.blank).length !== 2) problems.push(`「${s.text}」: blank は、文の中に1回だけ出る部分です`);
		if (new Set([s.blank, ...s.wrong]).size !== 4) problems.push(`「${s.text}」: wrong が重なっています`);
		if (new Set([s.ja, ...s.mistranslations]).size !== 4) problems.push(`「${s.text}」: mistranslations が重なっています`);
	}
	for (const { text, ipa, kana } of [...words, ...sentences]) {
		if (!SCRIPT[task.language.script].test(text)) problems.push(`「${text}」: ${task.label}の文字ではありません`);
		if (!/^(\/[^/[\]]+\/|\[[^/[\]]+\])$/.test(ipa)) problems.push(`「${text}」: ipa は /…/ か […] で囲みます`);
		// よくある書き間違い: 強勢 ' と ˈ、長音 : と ː、g と ɡ
		const odd = ipa.match(/['’:g0-9A-Z?!,]/u);
		if (odd) problems.push(`「${text}」: ipa に使えない文字「${odd[0]}」があります（ˈ ː ɡ を使います）`);
		if (!KANA_LANGS.includes(task.language.code)) { if (kana) problems.push(`「${text}」: ${task.label}の課に kana は書きません`); continue; }
		if (kana && !/^[ァ-ヴー]+( [ァ-ヴー]+)*$/.test(kana)) problems.push(`「${text}」: kana はカタカナと「ー」だけで、語の間は半角の空白1つです`);
		try { if (!odd) fromIpa(ipa, task.language.code); } catch (error) { problems.push(`「${text}」: ${error.message}`); }
	}
	return problems;
}
