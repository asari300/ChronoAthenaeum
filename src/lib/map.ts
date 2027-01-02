// オントロジーマップがブラウザに渡すデータ。1ページと、分けて読む JSON だけで動く（語や点ごとのページは作らない）。
import { LANGS, PER_FILE, aboutLinks, areaOf, checkMap, chunk, fold, layout, loadOntology, readNodes, readWords, similarPages } from '../../lib/map.mjs';
import { kanaOf, plain } from '../../lib/kana.mjs';
import { countWords } from '../../lib/words.mjs';
import { library, taskOf, type Doc } from './library';

type Row = {
	w: string; n: number; pos: string; ja?: string[]; ipa?: string; to_ja?: string[]; reading?: string;
	near?: Record<string, [string, number][]>; with?: [string, string, number, number, number][];
	from?: [string, string][]; kin?: [string, string][]; into?: [string, string][]; related?: [string, string][];
	etymology?: unknown; links?: { rel: string; lang: string; word: string; gloss?: string; source?: { name?: string; url?: string } }[];
	nodes?: string[];
};
const words = new Map<string, ReturnType<typeof countWords>>();
/** 記事の言葉。よく出る言葉のページと、内容の近さの両方で使うので、1回だけ数える。 */
export const wordsOf = (t: Doc) => words.get(t.id) ?? words.set(t.id, countWords(`${t.data.title}\n${t.data.summary ?? ''}\n${t.body ?? ''}`)).get(t.id)!;

async function build(): Promise<Map<string, unknown>> {
	const files = new Map<string, unknown>();
	const o = loadOntology();
	const nodes = checkMap(readNodes(), [], o).nodes.sort((a, b) => a.id.localeCompare(b.id));
	const at = new Map(nodes.map((n, i) => [n.id, i]));
	const areas = nodes.map((n) => areaOf(n.field, o));
	const edges = nodes.flatMap((n, i) => n.links.map((l) => [i, at.get(l.to)!, l.rel, l.status] as const));
	const xy = layout(nodes.map((n, i) => ({ ...n, area: areas[i] })), edges, o.areas);

	// 記事。原文のページと語学の課は入れない
	const lib = await library();
	const docs = [...lib.topics, ...lib.stories];
	const label = (d: Doc) => taskOf(d.data.task)?.label ?? d.data.task ?? '';
	const about = aboutLinks(nodes, docs.map((d) => ({ id: d.id, title: d.data.title, summary: d.data.summary, tags: d.data.tags, about: d.data.about })));
	const similar = similarPages(await Promise.all(docs.map(async (d) => ({ id: d.id, words: await wordsOf(d) }))));
	const title = new Map(docs.map((d) => [d.id, [d.id, d.data.title, label(d)]]));
	files.set('pages', docs.map((d) => title.get(d.id)));
	chunk(docs, PER_FILE.pages).forEach((part: Doc[], k: number) =>
		files.set(`p-${k}`, Object.fromEntries(part.map((d, i) => [d.id, {
			summary: d.data.summary ?? '',
			about: about.filter((a) => a.page === d.id).map((a) => [a.node, a.by]),
			similar: similar[k * PER_FILE.pages + i].map(([id, s]: [string, number]) => [...title.get(id)!, s]),
		}]))),
	);

	// 言葉
	const { words: rows, about: corpora } = readWords() as { words: Record<string, Row[]>; about: Record<string, unknown> };
	const gloss = new Map<string, [string, number]>();
	for (const [lang, list] of Object.entries(rows))
		for (const r of list) {
			const sure = r.ja?.[0];
			const close = r.near?.ja?.[0]?.[0];
			gloss.set(`${lang}:${r.w}`, lang === 'ja' ? [sure ?? '', 0] : sure ? [sure, 0] : [close ?? '', 1]);
		}
	const g = (lang: string, w: string) => gloss.get(`${lang}:${w}`);
	const nodeOf = new Map<string, string[]>();
	const join = (key: string, id: string) => { if (gloss.has(key) && !nodeOf.get(key)?.includes(id)) nodeOf.set(key, [...(nodeOf.get(key) ?? []), id]); };
	const folded = new Map<string, string[]>();
	for (const key of gloss.keys()) { const [l, ...w] = key.split(':'); const f = fold(w.join(':')); folded.set(f, [...(folded.get(f) ?? []), `${l}:${w.join(':')}`]); }
	for (const n of nodes) {
		for (const w of n.words) join(w, n.id);
		// 神や場所の名前は、同じつづりの語があれば結ぶ。技術の名前は、ふつうの語と取り違えるので結ばない
		if (['figure', 'motif', 'place'].includes(n.type)) for (const name of [n.ja, ...n.names]) for (const key of folded.get(fold(name)) ?? []) join(key, n.id);
	}
	const wordsOfNode = new Map<string, unknown[]>();
	for (const [key, ids] of nodeOf) for (const id of ids) { const [l, ...w] = key.split(':'); wordsOfNode.set(id, [...(wordsOfNode.get(id) ?? []), [l, w.join(':'), ...(g(l, w.join(':')) ?? ['', 0])]]); }
	for (const [lang, list] of Object.entries(rows)) {
		if (!list.length) continue;
		files.set(`w-${lang}`, list.map((r) => [r.w, ...g(lang, r.w)!]));
		chunk(list, PER_FILE.words).forEach((part: Row[], k: number) =>
			files.set(`w-${lang}-${k}`, Object.fromEntries(part.map((r) => [r.w, {
				...r, w: undefined, n: r.n || undefined, pos: r.pos || undefined, ipa: r.ipa ? plain(kanaOf({ ipa: r.ipa }, lang) ?? [{ k: r.ipa }]) : undefined,
				near: r.near && Object.entries(r.near).flatMap(([l, v]) => v.map(([w, s]) => [l, w, s, ...(g(l, w) ?? ['', 0])])),
				with: r.with?.map((x) => [...x, ...(g(lang, x[1]) ?? ['', 0])]),
				kin: r.kin?.map(([l, w]) => [l, w, ...(g(l, w) ?? ['', 0])]),
				into: r.into?.map(([l, w]) => [l, w, ...(g(l, w) ?? ['', 0])]),
				related: r.related?.map(([l, w]) => [l, w, ...(g(l, w) ?? ['', 0])]),
				from: r.from?.map(([l, w]) => (gloss.has(`${l}:${w}`) ? [l, w, ...g(l, w)!] : [l, w])),
				links: r.links?.map((x) => ({ ...x, here: gloss.has(`${x.lang}:${x.word}`) || undefined })),
				nodes: nodeOf.get(`${lang}:${r.w}`)?.map((id) => [id, nodes[at.get(id)!].ja]),
			}]))),
		);
	}

	const into = nodes.map((): unknown[] => []);
	for (const n of nodes) for (const l of n.links) into[at.get(l.to)!].push({ ...l, to: undefined, from: n.id });
	chunk(nodes, PER_FILE.nodes).forEach((part, k: number) =>
		files.set(`n-${k}`, Object.fromEntries((part as typeof nodes).map((n, i) => [n.id, {
			names: n.names, note: n.note, source: n.source, out: n.links, in: into[k * PER_FILE.nodes + i],
			words: wordsOfNode.get(n.id)?.slice(0, 12),
			pages: about.filter((a) => a.node === n.id).slice(0, 40).map((a) => [...title.get(a.page)!, a.by]),
		}]))),
	);
	files.set('index', {
		types: o.types, groups: o.groups, relations: o.relations, status: o.status,
		areas: Object.fromEntries(Object.entries(o.areas as Record<string, { label: string }>).map(([k, v]) => [k, v.label])),
		per: PER_FILE,
		langs: Object.fromEntries(Object.entries(LANGS).filter(([l]) => rows[l]?.length).map(([l, name]) => [l, { name, ...(corpora[l] as object) }])),
		nodes: nodes.map((n, i) => [n.id, n.ja, n.type, n.field, areas[i], ...xy[i], n.names.join('|')]),
		edges,
	});
	return files;
}
let cache: Promise<Map<string, unknown>> | undefined;
export const mapFiles = () => (import.meta.env.DEV ? build() : (cache ??= build()));
