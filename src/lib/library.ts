// ページどうしのつながり（日 → タスク → トピック → 原文）を1か所で組み立てる。
import { getCollection, type CollectionEntry } from 'astro:content';
import { backfilledDays } from '../../lib/backfill.mjs';
import { labelDate } from '../../lib/dates.mjs';
import { readDecks } from '../../lib/cards.mjs';
import { readRatings } from '../../lib/ratings.mjs';
import { readingChars } from '../../lib/reading.mjs';
import { STACKS, loadTasks } from '../../lib/stacks.mjs';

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
		topics: at('topic').sort(
			(a, b) => b.data.date!.localeCompare(a.data.date!) || (b.data.impact ?? 0) - (a.data.impact ?? 0),
		),
		tasksOf: (date: string) =>
			at('task')
				.filter((d) => d.data.date === date)
				.sort((a, b) => (order.get(a.data.task!) ?? 99) - (order.get(b.data.task!) ?? 99)),
		topicsOf: (taskPage: string) =>
			at('topic')
				.filter((d) => d.id.startsWith(`${taskPage}/`))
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
	cards: { id: string; level?: 'basic' | 'main' }[];
};
export const decks = (): Deck[] =>
	readDecks(STACKS)
		.map((d) => d.data as Deck)
		.sort((a, b) => b.created.localeCompare(a.created));

/** その日のテーマを、回（Part）ごとに分ける。 */
export async function partsOf(date: string) {
	const list = (await library()).tasksOf(date);
	return [...new Set(list.map((t) => t.data.part ?? 1))].sort().map((part) => ({ part, tasks: list.filter((t) => (t.data.part ?? 1) === part) }));
}

/** その回を全部読むのにかかる、おおよその分数（原文のページは含めない）。 */
export async function minutesFor(date: string, part = 1) {
	const lib = await library();
	const pages = [part === 1 ? lib.byId.get(date) : undefined, ...lib.tasksOf(date).filter((t) => (t.data.part ?? 1) === part).flatMap((t) => [t, ...lib.topicsOf(t.id)])];
	return Math.max(1, Math.round(pages.reduce((n, p) => n + readingChars(p?.body ?? ''), 0) / 500));
}

/** 過去の出来事の日付。分かるところまでを出す。 */
export const eventDate = (date: string) => {
	const [y, m, d] = date.split('-').map(Number);
	return `${y}年${m ? `${m}月` : ''}${d ? `${d}日` : ''}`;
};

export const shortDate = (date: string) => labelDate(date).replace(/^\d+年/, '');
export { labelDate };
