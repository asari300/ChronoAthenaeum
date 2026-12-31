// 左の目次を、いま見ているページの周りだけにする。全ページを並べると日ごとに重くなるため。
import { defineRouteMiddleware, type StarlightRouteData } from '@astrojs/starlight/route-data';
import { href, groupsOf, library, shortDate, taskOf, tasks, type Doc } from './lib/library';

type Entry = StarlightRouteData['sidebar'][number];

export const onRequest = defineRouteMiddleware(async (context) => {
	const route = context.locals.starlightRoute;
	const lib = await library();
	const here = context.url.pathname.replace(/\/?$/, '/');
	const link = (label: string, to: string): Entry => ({
		type: 'link',
		label,
		href: to,
		isCurrent: to === here,
		badge: undefined,
		attrs: {},
	});
	const group = (label: string, entries: Entry[], collapsed = false): Entry => ({
		type: 'group',
		label,
		entries,
		collapsed,
		badge: undefined,
	});
	const some = (...entry: Entry[]) => entry.filter((e) => e.type !== 'group' || e.entries.length > 0);

	const date = route.entry.data.date ?? lib.days[0]?.data.date;
	const taskEntry = (task: Doc) => {
		const topics = lib.topicsOf(task.id);
		const label = taskOf(task.data.task)?.label ?? task.data.title;
		if (!topics.length) return link(label, href(task.id));
		const open = here.startsWith(href(task.id));
		return group(label, [link('まとめ', href(task.id)), ...topics.map((t) => link(t.data.title, href(t.id)))], !open);
	};
	const groups = date ? await groupsOf(date) : [];
	const dayEntries: Entry[] = date
		? [
				link('この日のまとめ', href(date)),
				...groups.flatMap(({ id, label, tasks }) => (id === 'news' ? tasks.map(taskEntry) : [group(label, tasks.map(taskEntry), !tasks.some((t) => here.startsWith(href(t.id))))])),
			]
		: [];

	route.sidebar = some(
		link('最新', href('')),
		link('オントロジーマップ', href('map')),
		group(date ? shortDate(date) : 'まだ記録がありません', dayEntries),
		group('ほかの日', lib.days.filter((d) => d.data.date !== date).slice(0, 7).map((d) => link(shortDate(d.data.date!), href(d.id)))),
		group('週と月のまとめ', [
			...lib.weekly.slice(0, 4).map((d) => link(d.data.title, href(d.id))),
			...lib.monthly.slice(0, 3).map((d) => link(d.data.title, href(d.id))),
		]),
		group('分野から探す', [link('すべての収集テーマ', href('tasks')), ...tasks.map((t) => link(t.label, href(`tasks/${t.id}`)))], !here.startsWith(href('tasks'))),
		group('採点・学習・分析', [link('採点の一覧', href('ratings')), ...lib.ratingWeeks.slice(0, 4).map((d) => link(d.data.title, href(d.id))), link('今日の復習', href('review')), link('学習カード', href('study')), link('これまでの統計', href('stats')), link('よく出る言葉', href('words'))]),
	);

	// 前後のページ: 日は前後の日、トピックは同じタスクの中を移動する。
	const siblings = (list: Doc[], id: string) => {
		const i = list.findIndex((d) => d.id === id);
		const to = (d?: Doc) => (d ? (link(d.data.level === 'day' ? shortDate(d.data.date!) : d.data.title, href(d.id)) as never) : undefined);
		return i < 0 ? { prev: undefined, next: undefined } : { prev: to(list[i - 1]), next: to(list[i + 1]) };
	};
	const { level } = route.entry.data;
	if (level === 'day') route.pagination = siblings([...lib.days].reverse(), route.id);
	else if (level === 'topic') route.pagination = siblings(lib.topicsOf(route.id.split('/').slice(0, 2).join('/')), route.id);
	else if (level === 'lesson' || level === 'story') route.pagination = siblings(lib.itemsFor(route.entry.data.task!).reverse(), route.id); // 前の課と次の課
	else route.pagination = { prev: undefined, next: undefined };
});
