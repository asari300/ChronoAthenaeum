// ページどうしのつながり（日 → タスク → トピック → 原文）を1か所で組み立てる。
import { getCollection, type CollectionEntry } from 'astro:content';
import { backfilledDays } from '../../lib/backfill.mjs';
import { labelDate } from '../../lib/dates.mjs';
import { readDecks } from '../../lib/cards.mjs';
import { splitDays } from '../../lib/progress.mjs';
import { readRatings } from '../../lib/ratings.mjs';
import { lessonDecks } from '../../lib/lessons.mjs';
import { groupId, readingMinutes } from '../../lib/reading.mjs';
import { STACKS, loadTasks, readPages } from '../../lib/stacks.mjs';
import { ITEM_LEVELS, TRACKS } from '../../lib/tracks.mjs';

export type Doc = CollectionEntry<'docs'>;
export type Task = {
	id: string;
	label: string;
	group: string;
	proposal?: boolean;
	share?: string;
	focus: string;
	schedule: { type: 'daily' | 'weekly'; days?: number[] };
	sections?: { id: string; label: string }[];
	language?: { code: string; variety: string };
};

export const tasks: Task[] = loadTasks();
export const taskOf = (id?: string) => tasks.find((t) => t.id === id);
export const sectionOf = (task?: string, section?: string) =>
	taskOf(task)?.sections?.find((s) => s.id === section)?.label;

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export const href = (id: string) => `${BASE}/${id ? `${id}/` : ''}`;

const order = new Map(tasks.map((t, i) => [t.id, i]));
let cache: Promise<Library> | undefined;

async function build() {
	const docs = await getCollection('docs');
	const at = (level: Doc['data']['level']) => docs.filter((d) => d.data.level === level);
	const newest = (a: Doc, b: Doc) => b.id.localeCompare(a.id);
	const byId = new Map(docs.map((d) => [d.id, d]));
	return {
		byId,
		/** 日付 → あとから書いた日 */
		backfilled: backfilledDays(docs) as Map<string, string>,
		days: at('day').sort(newest),
		weekly: at('weekly').sort(newest),
		monthly: at('monthly').sort(newest),
		ratingWeeks: at('ratings').sort(newest),
		/** 技術の記事だけ。語学と趣味は入らない */
		topics: at('topic').sort(
			(a, b) => b.data.date!.localeCompare(a.data.date!) || (b.data.impact ?? 0) - (a.data.impact ?? 0),
		),
		lessons: at('lesson').sort(newest),
		stories: at('story').sort(newest),
		itemsFor: (task: string) => docs.filter((d) => ITEM_LEVELS.includes(d.data.level!) && d.data.task === task).sort(newest),
		tasksOf: (date: string) =>
			at('task')
				.filter((d) => d.data.date === date)
				.sort((a, b) => (order.get(a.data.task!) ?? 99) - (order.get(b.data.task!) ?? 99)),
		topicsOf: (taskPage: string) =>
			docs
				.filter((d) => ITEM_LEVELS.includes(d.data.level!) && d.id.startsWith(`${taskPage}/`))
				.sort((a, b) => (b.data.impact ?? 0) - (a.data.impact ?? 0) || a.id.localeCompare(b.id)),
	};
}
export type Library = Awaited<ReturnType<typeof build>>;
/** ビルド中は1回だけ組み立てる。開発中は毎回読み直す。 */
export const library = () => (import.meta.env.DEV ? build() : (cache ??= build()));

export type Rating = {
	key: string;
	title: string;
	impact?: number;
	stars: Record<string, number>;
	comment: string;
	study: boolean;
	changedAt: Record<string, string>;
	updatedAt: string;
};
let saved: Promise<Rating[]> | undefined;
export const ratings = (): Promise<Rating[]> =>
	import.meta.env.DEV ? readRatings(STACKS) : (saved ??= readRatings(STACKS));

export type Deck = {
	key: string;
	title: string;
	field: string;
	source: string;
	created: string;
	/** 語学の課だけ。言語の名前 */
	group?: string;
	cards: { id: string; level?: 'basic' | 'main'; rank?: number }[];
};
let deckCache: Deck[] | undefined;
/** 学習カードと、語学の課から作ったカード。 */
export const decks = (): Deck[] =>
	(import.meta.env.DEV ? undefined : deckCache) ??
	(deckCache = [...readDecks(STACKS), ...lessonDecks(readPages(), tasks)]
		.map((d) => d.data as Deck)
		.sort((a, b) => b.created.localeCompare(a.created)));

/** 埋め込むときに要るものだけにした採点。コメントは入れない。 */
export const slim = (r?: Rating) => r && { key: r.key, title: '', stars: r.stars, changedAt: { ...r.changedAt, comment: undefined }, updatedAt: r.updatedAt, comment: '', study: r.study };

/** 日のページのまとまり。技術のニュース、同じ日に足した Part 2、語学、趣味の順。分数には、原文のページを含めない。 */
export async function groupsOf(date: string) {
	const lib = await library();
	const list = lib.tasksOf(date);
	const idOf = (t: Doc) => groupId(t.data.task, t.data.part);
	const rank = (id: string) => (id === 'news' ? 0 : id.startsWith('part-') ? Number(id.slice(5)) : 10 + TRACKS.findIndex((t) => t.id === id));
	return [...new Set(['news', ...list.map(idOf)])]
		.sort((a, b) => rank(a) - rank(b))
		.map((id) => {
			const own = list.filter((t) => idOf(t) === id);
			const pages = [id === 'news' ? lib.byId.get(date) : undefined, ...own.flatMap((t) => [t, ...lib.topicsOf(t.id)])].filter((p) => !!p);
			return {
				id,
				label: id === 'news' ? '' : (TRACKS.find((t) => t.id === id)?.label ?? `Part ${id.slice(5)}`),
				tasks: own,
				minutes: Math.max(1, Math.round(readingMinutes(pages))),
			};
		});
}

/** 日付ごとの、採点の対象になる技術のトピック。 */
export async function dayTopics(): Promise<Record<string, string[]>> {
	const lib = await library();
	const days: Record<string, string[]> = Object.fromEntries(lib.days.map((d) => [d.data.date!, []]));
	for (const t of lib.topics) days[t.data.date!]?.push(t.id);
	return days;
}
let split: Promise<{ done: string[]; open: string[] }> | undefined;
/** 採点が終わった日と、終わっていない日。決め方は lib/progress.mjs */
export const daysByProgress = () => {
	const make = async () => {
		const saved = new Map((await ratings()).map((r) => [r.key, r]));
		return splitDays(await dayTopics(), (key: string) => saved.get(key));
	};
	return import.meta.env.DEV ? make() : (split ??= make());
};

/** 過去の出来事の日付。分かるところまでを出す。 */
export const eventDate = (date: string) => {
	const [y, m, d] = date.split('-').map(Number);
	return `${y}年${m ? `${m}月` : ''}${d ? `${d}日` : ''}`;
};

export const shortDate = (date: string) => labelDate(date).replace(/^\d+年/, '');
export { labelDate };
