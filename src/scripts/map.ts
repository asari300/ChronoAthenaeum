// オントロジーマップ。開いた点の周りだけを読み込む。場所は URL の # に入るので、戻る、共有、しおりが効く。
//   #n/<点>  #p/<記事>  #w/<言語>/<語>
type Item = { to?: string; name: string; sub?: string; tag: string; status?: string; note?: string; sources?: { title: string; url: string }[]; score?: string; lang?: string };
type Group = { id: string; label: string; items: Item[]; computed?: boolean };
type View = { key: string; name: string; kind: string; area?: string; lines: string[]; source?: { title: string; url: string }; open?: string; groups: Group[] };

const root = document.querySelector<HTMLElement>('#cs-map')!;
const $ = <T extends Element = HTMLElement>(q: string) => root.querySelector<T>(q)!;
const base = root.dataset.base ?? '';
const files = new Map<string, Promise<any>>();
const get = (file: string) => {
	if (!files.has(file)) files.set(file, fetch(`${base}/data/map/${encodeURIComponent(file)}.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).catch((e) => { files.delete(file); throw e; }));
	return files.get(file)!;
};
const el = (tag: string, props: Record<string, unknown> = {}, ...kids: (Node | string | undefined)[]) => {
	const e = document.createElement(tag);
	for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) k in e && k !== 'list' ? ((e as any)[k] = v) : e.setAttribute(k, String(v));
	e.append(...kids.filter((k): k is Node | string => k !== undefined && k !== ''));
	return e;
};
const safe = (url?: string) => (url && /^https:\/\//.test(url) ? url : undefined);
const link = (s: { title?: string; name?: string; url?: string }) => (safe(s.url) ? el('a', { href: s.url!, rel: 'noreferrer', target: '_blank' }, s.title || s.name || s.url!) : el('span', {}, s.title || s.name || ''));
const fold = (s: string) => s.normalize('NFKC').toLowerCase().trim();
const bare = (s: string) => fold(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const OLD: Record<string, string> = { ang: '古英語', enm: '中英語', goh: '古高ドイツ語', gmh: '中高ドイツ語', la: 'ラテン語', fro: '古フランス語', frm: '中期フランス語', xno: 'アングロ・ノルマン語', gem: 'ゲルマン語', ota: 'オスマン・トルコ語', ar: 'アラビア語', fa: 'ペルシャ語', sa: 'サンスクリット', non: '古ノルド語', it: 'イタリア語', pt: 'ポルトガル語', nl: 'オランダ語', gkm: '中世ギリシャ語', orv: '古東スラヴ語', cu: '古教会スラヴ語', zh: '中国語', ko: '韓国語', he: 'ヘブライ語', ltc: '中古中国語', ojp: '上代日本語', osp: '古スペイン語', pro: '古オック語', dum: '中オランダ語', gml: '中低ドイツ語', osx: '古ザクセン語', frk: 'フランク語', got: 'ゴート語', sv: 'スウェーデン語', da: 'デンマーク語', pl: 'ポーランド語', 'gem-pro': 'ゲルマン祖語', 'ine-pro': 'インド・ヨーロッパ祖語', 'sla-pro': 'スラヴ祖語', 'grk-pro': 'ギリシャ祖語', 'itc-pro': 'イタリック祖語', 'trk-pro': 'テュルク祖語' };
const DICT: Record<string, string> = { derived_from: 'もとの語', borrowed_from: '借りた元', cognate: '同源の語', component: '部品', synonym: '似た意味', antonym: '反対の意味', false_friend: '似て非なる語' };
const PAIR: Record<string, [string, string]> = { amod: ['付く形容詞', 'かかる名詞'], obj: ['目的語', '動詞（〜を）'], subj: ['主語', '動詞（〜が）'], obl: ['補う名詞', '動詞'], adv: ['副詞', 'かかる語'], noun: ['組む名詞', '組む名詞'] };
const POS: Record<string, string> = { NOUN: '名詞', VERB: '動詞', ADJ: '形容詞', ADV: '副詞' };
const BY: Record<string, string> = { about: 'この項目の記事', tag: 'タグが一致', text: '題か要約に登場' };

let index: any;
const nodeAt = new Map<string, number>();
const langName = (l: string) => index.langs[l]?.name ?? OLD[l] ?? l;
const glossed = (g?: string, near?: number) => (g ? `${near ? '≈ ' : ''}${g}` : undefined);

async function viewOf(key: string): Promise<View> {
	const [kind, ...rest] = key.split('/');
	const id = rest.join('/');
	if (kind === 'n') {
		const i = nodeAt.get(id);
		if (i === undefined) throw new Error('none');
		const [, name, type, field, area] = index.nodes[i];
		const d = (await get(`n-${Math.floor(i / index.per.nodes)}`))[id];
		const groups = new Map<string, Group>();
		const add = (l: any, other: string, side: 'out' | 'in') => {
			const rel = index.relations[l.rel];
			const g = groups.get(rel.group) ?? { id: rel.group, label: index.groups[rel.group], items: [] };
			const o = index.nodes[nodeAt.get(other)!];
			g.items.push({ to: `n/${other}`, name: o[1], sub: o[3], tag: rel[side], status: l.status, note: l.note, sources: l.sources });
			groups.set(rel.group, g);
		};
		for (const l of d.out) add(l, l.to, 'out');
		for (const l of d.in) add(l, l.from, 'in');
		const ordered = Object.keys(index.groups).filter((g) => groups.has(g)).map((g) => groups.get(g)!);
		if (d.words) ordered.push({ id: 'word', label: '言葉', items: d.words.map(([l, w, g, n]: any[]) => ({ to: `w/${l}/${w}`, name: w, sub: `${langName(l)}${g ? `、${glossed(g, n)}` : ''}`, tag: '同じ名前か、もとの語', status: 'computed' })) });
		if (d.pages.length) ordered.push({ id: 'page', label: '記事', items: d.pages.map(([p, title, task, by]: string[]) => ({ to: `p/${p}`, name: title, sub: `${task}、${p.slice(0, 10)}`, tag: BY[by], status: by === 'text' ? 'computed' : undefined })) });
		return { key, name, kind: [...new Set([index.types[type], field])].join('、'), area, lines: [d.names.length ? `別の呼び方: ${d.names.join('、')}` : '', d.note], source: d.source, groups: ordered };
	}
	if (kind === 'p') {
		const pages = await get('pages');
		const i = pages.findIndex((p: string[]) => p[0] === id);
		if (i < 0) throw new Error('none');
		const d = (await get(`p-${Math.floor(i / index.per.pages)}`))[id];
		return {
			key, name: pages[i][1], kind: `記事、${pages[i][2]}、${id.slice(0, 10)}`, lines: [d.summary], open: `${base}/${id}/`,
			groups: [
				{ id: 'about', label: '出てくる項目', items: d.about.map(([n, by]: string[]) => { const o = index.nodes[nodeAt.get(n)!]; return { to: `n/${n}`, name: o[1], sub: o[3], tag: by === 'about' ? 'この記事の主題' : BY[by], status: by === 'text' ? 'computed' : undefined }; }) },
				{ id: 'similar', label: '文章が近い記事', computed: true, items: d.similar.map(([p, title, task, s]: any[]) => ({ to: `p/${p}`, name: title, sub: `${task}、${p.slice(0, 10)}`, tag: '文章の近さ', score: String(s), status: 'computed' })) },
			].filter((g) => g.items.length),
		};
	}
	const [lang, ...w] = rest;
	const word = w.join('/');
	const list = await get(`w-${lang}`);
	const i = list.findIndex((x: string[]) => x[0] === word);
	if (i < 0) throw new Error('none');
	const d = (await get(`w-${lang}-${Math.floor(i / index.per.words)}`))[word];
	const item = (tag: string, status = 'computed') => ([l, w, g, n]: any[]): Item => ({ to: `w/${l}/${w}`, name: w, sub: [l === lang ? '' : langName(l), glossed(g, n)].filter(Boolean).join('、'), tag, status, lang: l });
	const groups: Group[] = [
		{ id: 'node', label: '地図の項目', items: (d.nodes ?? []).map(([id, name]: string[]) => ({ to: `n/${id}`, name, sub: index.nodes[nodeAt.get(id)!][3], tag: 'この語の項目' })) },
		{ id: 'ja', label: '訳', items: (d.to_ja ?? []).map((g: string) => ({ to: `w/ja/${g}`, name: g, tag: '訳', status: 'attested', lang: 'ja' })) },
		{ id: 'root', label: '語源（辞典）', items: (d.links ?? []).map((x: any) => ({ to: x.here && `w/${x.lang}/${x.word}`, name: x.word, sub: [langName(x.lang), x.gloss].filter(Boolean).join('、'), tag: DICT[x.rel] ?? x.rel, status: 'attested', sources: x.source ? [{ title: x.source.name, url: x.source.url }] : undefined })) },
		{ id: 'etym', label: '語源（自動）', computed: true, items: [
			...(d.from ?? []).map((x: any[]) => (x.length > 2 ? item('もとの語')(x) : { name: x[1], sub: langName(x[0]), tag: 'もとの語', status: 'computed' })),
			...(d.kin ?? []).map(item('もとが同じ語')), ...(d.into ?? []).map(item('ここから出た語')), ...(d.related ?? []).map(item('語源でつながる語')),
		] },
		{ id: 'with', label: '一緒に使う語', computed: true, items: (d.with ?? []).map(([rel, w, side, s, n, g, near]: any[]) => ({ to: `w/${lang}/${w}`, name: w, sub: glossed(g, near), tag: PAIR[rel][side], score: `${s}（${n}回）`, status: 'computed' })) },
		{ id: 'near', label: '意味の近い語', computed: true, items: (d.near ?? []).filter((x: any[]) => x[0] === lang).map(([l, w, s, g, n]: any[]) => ({ ...item('意味の近さ')([l, w, g, n]), score: String(s) })) },
		{ id: 'cross', label: 'ほかの言語で近い語', computed: true, items: (d.near ?? []).filter((x: any[]) => x[0] !== lang).map(([l, w, s, g, n]: any[]) => ({ ...item(langName(l))([l, w, g, n]), sub: glossed(g, n), score: String(s) })) },
	];
	const [, gloss, near] = list[i];
	return {
		key, name: word, kind: [langName(lang), POS[d.pos]].filter(Boolean).join('、'),
		lines: [[d.reading, d.ipa].filter(Boolean).join('　'), d.ja?.length ? d.ja.join('／') : gloss ? `${near ? 'いちばん近い日本語: ' : ''}${gloss}` : '', d.etymology?.ja ?? (typeof d.etymology === 'string' ? d.etymology : '')],
		groups: groups.filter((g) => g.items.length),
	};
}

// たどった道
type Step = { key: string; name: string; via?: string; status?: string };
let trail: Step[] = (() => { try { return JSON.parse(sessionStorage.getItem('cs-map-trail') ?? '[]'); } catch { return []; } })();
let via: { from: string; to: string; tag: string; status?: string } | undefined;
let view: View | undefined;
const hidden = new Set<string>();
const statusName: Record<string, string> = { interpretation: '解釈', disputed: '異論あり' };

function drawTrail() {
	const nav = $('.cs-map-trail');
	const ol = el('ol');
	trail.forEach((s, i) => {
		if (s.via) ol.append(el('li', { className: `via ${s.status ?? ''}` }, `${s.via}${statusName[s.status ?? ''] ? `・${statusName[s.status!]}` : ''}`));
		ol.append(el('li', {}, i === trail.length - 1 ? el('b', { ariaCurrent: 'page' }, s.name) : el('a', { href: `#${s.key}`, onclick: () => { via = undefined; } }, s.name)));
	});
	nav.hidden = trail.length < 2;
	nav.replaceChildren(ol, ...(trail.length > 1 ? [el('button', { type: 'button', onclick: () => { trail = trail.slice(-1); save(); drawTrail(); } }, '道を消す')] : []));
	ol.scrollLeft = ol.scrollWidth;
}
const save = () => { try { sessionStorage.setItem('cs-map-trail', JSON.stringify(trail.slice(-40))); } catch { /* 保存できなくても動く */ } };

const go = (item: Item) => (e?: Event) => {
	if (!item.to || !view) return;
	via = { from: view.key, to: item.to, tag: item.tag, status: item.status };
	if (e?.currentTarget instanceof HTMLAnchorElement) return; // リンクが # を変える
	location.hash = item.to;
};
const pill = (item: Item, area?: string) =>
	el(item.to ? 'a' : 'span', { className: `pill ${item.status ?? 'attested'} ${area ?? ''}`, href: item.to && `#${item.to}`, onclick: item.to && go(item) }, el('small', {}, `${item.tag}${item.score && !/（/.test(item.score) ? ` ${item.score}` : ''}${statusName[item.status ?? ''] ? `・${statusName[item.status!]}` : ''}`), el('span', {}, item.name));
const areaOf = (to?: string) => (to?.startsWith('n/') ? index.nodes[nodeAt.get(to.slice(2))!][4] : undefined);

function draw() {
	if (!view) return;
	const v = view;
	$('.cs-map-filters').replaceChildren(...v.groups.map((g) => el('button', { type: 'button', ariaPressed: String(!hidden.has(g.id)), onclick: () => { hidden.has(g.id) ? hidden.delete(g.id) : hidden.add(g.id); draw(); } }, `${g.label} ${g.items.length}`)));
	const groups = v.groups.filter((g) => !hidden.has(g.id));
	// 図には、まとまりごとに少しずつ取り、多すぎない数だけ出す
	const room = innerWidth < 700 ? 12 : 18;
	const pick: Item[][] = groups.map(() => []);
	for (let k = 0, n = 0; n < room && groups.some((g) => g.items.length > k); k++) groups.forEach((g, i) => { if (n < room && g.items[k]) { pick[i].push(g.items[k]); n++; } });
	const shown = pick.flat();
	const total = groups.reduce((n, g) => n + g.items.length, 0);
	const half = Math.ceil(shown.length / 2);
	const [left, right] = [$('.left'), $('.right')];
	left.replaceChildren(...shown.slice(0, half).map((i) => pill(i, areaOf(i.to))));
	right.replaceChildren(...shown.slice(half).map((i) => pill(i, areaOf(i.to))));
	$('.center').replaceChildren(el('div', { className: `pill now ${v.area ?? ''}` }, el('span', {}, v.name)));
	wires(shown);
	const detail = $('.cs-map-detail');
	detail.replaceChildren(
		el('h2', {}, v.name),
		el('p', { className: 'cs-meta' }, v.kind),
		...v.lines.filter(Boolean).map((l) => el('p', {}, l)),
		...(v.source ? [el('p', { className: 'src' }, '出典: ', link(v.source))] : []),
		...(v.open ? [el('p', {}, el('a', { href: v.open }, '記事を開く'))] : []),
		...(v.key.startsWith('n/') ? [pathForm(v)] : []),
		...groups.map((g) => el('section', {}, el('h3', {}, g.label, g.computed ? el('small', {}, '計算') : ''), el('ul', {}, ...g.items.map((i) => el('li', { className: i.status ?? 'attested' },
			el('p', {}, el('small', {}, i.tag), ' ', i.to ? el('a', { href: `#${i.to}`, onclick: go(i) }, i.name) : el('b', {}, i.name), i.sub ? el('span', { className: 'sub' }, i.sub) : '', i.score ? el('span', { className: 'num' }, i.score) : '', statusName[i.status ?? ''] ? el('span', { className: 'mark' }, statusName[i.status!]) : ''),
			i.note ? el('p', { className: 'why' }, i.note) : '',
			i.sources?.length ? el('p', { className: 'src' }, '出典: ', ...i.sources.flatMap((s, k) => [k ? '、' : '', link(s)])) : '',
		))))),
	);
	if (total > shown.length) detail.querySelector('.cs-meta')!.append(`　つながり ${total}件（図には ${shown.length}件）`);
}

function wires(items: Item[]) {
	const board = $('.cs-map-board');
	const svg = $<SVGSVGElement>('.cs-map-board svg');
	const b = board.getBoundingClientRect();
	const c = $('.center .pill').getBoundingClientRect();
	svg.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`);
	svg.replaceChildren(...[...board.querySelectorAll('.left > *, .right > *')].map((p, i) => {
		const r = p.getBoundingClientRect();
		const onLeft = !!p.closest('.left');
		const [x1, y1] = [(onLeft ? c.left : c.right) - b.left, c.top + c.height / 2 - b.top];
		const [x2, y2] = [(onLeft ? r.right : r.left) - b.left, r.top + r.height / 2 - b.top];
		const m = (x1 + x2) / 2;
		const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
		path.setAttribute('d', `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`);
		path.setAttribute('class', items[i].status ?? 'attested');
		return path;
	}));
}

// 2つの項目のあいだの道。確かな線ほど通りやすい
const COST: Record<string, number> = { attested: 1, interpretation: 1.6, disputed: 2.4 };
function route(from: string, to: string): Step[] | undefined {
	const [s, t] = [nodeAt.get(from)!, nodeAt.get(to)!];
	const next = new Map<number, [number, string, string][]>();
	for (const [a, b, rel, st] of index.edges) {
		(next.get(a) ?? next.set(a, []).get(a)!).push([b, index.relations[rel].out, st]);
		(next.get(b) ?? next.set(b, []).get(b)!).push([a, index.relations[rel].in, st]);
	}
	const best = new Map<number, number>([[s, 0]]);
	const prev = new Map<number, [number, string, string]>();
	const open = new Set([s]);
	while (open.size) {
		const x = [...open].reduce((a, b) => (best.get(a)! <= best.get(b)! ? a : b));
		if (x === t) break;
		open.delete(x);
		for (const [y, tag, st] of next.get(x) ?? []) {
			const c = best.get(x)! + COST[st];
			if (c < (best.get(y) ?? Infinity)) { best.set(y, c); prev.set(y, [x, tag, st]); open.add(y); }
		}
	}
	if (!best.has(t)) return undefined;
	const steps: Step[] = [];
	for (let y = t; ; ) {
		const p = prev.get(y);
		steps.unshift({ key: `n/${index.nodes[y][0]}`, name: index.nodes[y][1], via: p?.[1], status: p?.[2] });
		if (!p) return steps;
		y = p[0];
	}
}
function pathForm(v: View) {
	const out = el('div', { className: 'route', ariaLive: 'polite' });
	const input = el('input', { type: 'search', placeholder: '例: ロスタム', autocomplete: 'off' }) as HTMLInputElement;
	input.setAttribute('list', 'cs-map-names');
	const form = el('form', { className: 'cs-map-path', onsubmit: (e: Event) => {
		e.preventDefault();
		const to = searchNodes(input.value)[0];
		if (!to) return out.replaceChildren(el('p', {}, 'その名前の項目が見つかりません。'));
		const steps = route(v.key.slice(2), to[0]);
		if (!steps) return out.replaceChildren(el('p', {}, `${v.name}から${to[1]}までは、まだ線がつながっていません。`));
		out.replaceChildren(
			el('ol', {}, ...steps.flatMap((s) => [s.via ? el('li', { className: `via ${s.status}` }, `${s.via}${statusName[s.status!] ? `・${statusName[s.status!]}` : ''}`) : '', el('li', {}, el('a', { href: `#${s.key}`, onclick: () => { via = undefined; } }, s.name))]).filter(Boolean) as Node[]),
			el('button', { type: 'button', onclick: () => { trail = [...steps]; save(); via = undefined; location.hash = steps.at(-1)!.key; } }, 'この道をたどる'),
		);
	} }, el('label', {}, 'ここからの行き先', input), el('button', { type: 'submit' }, '道を探す'));
	return el('div', {}, form, out);
}

async function open() {
	const key = decodeURIComponent(location.hash.slice(1));
	if (!/^[npw]\//.test(key)) return open_('n/amaterasu', true);
	return open_(key);
}
let turn = 0;
async function open_(key: string, first = false) {
	const mine = ++turn;
	showTab('near');
	try {
		if (first && !nodeAt.has(key.slice(2))) key = `n/${index.nodes[0]?.[0]}`;
		const v = await viewOf(key);
		if (mine !== turn) return;
		view = v;
	} catch (e) {
		if (mine === turn) $('.cs-map-detail').replaceChildren(el('p', { className: 'cs-warn' }, (e as Error).message === 'none' ? 'この項目は地図にありません。上の欄から探してください。' : 'データを読めませんでした。通信を確かめて、開き直してください。'));
		return;
	}
	const last = trail.at(-1);
	const at = trail.findIndex((s) => s.key === key);
	if (via?.to === key && last?.key === via.from) trail.push({ key, name: view.name, via: via.tag, status: via.status });
	else if (at >= 0) trail = trail.slice(0, at + 1);
	else trail = [{ key, name: view.name }];
	via = undefined;
	save();
	drawTrail();
	draw();
	document.title = `${view.name} | オントロジーマップ`;
}

// 探す
const searchNodes = (q: string): any[] => {
	const f = bare(q);
	if (!f) return [];
	const score = (n: any[]) => { const names = [n[1], ...n[7].split('|')].map(bare); return names.some((x) => x === f) ? 0 : names.some((x) => x.startsWith(f)) ? 1 : names.some((x) => x.includes(f)) ? 2 : 9; };
	return index.nodes.map((n: any[]) => [score(n), n]).filter((x: any[]) => x[0] < 9).sort((a: any[], b: any[]) => a[0] - b[0] || a[1][1].length - b[1][1].length).map((x: any[]) => x[1]);
};
async function search() {
	const form = $<HTMLFormElement>('.cs-map-find');
	const where = (form.elements.namedItem('where') as HTMLSelectElement).value;
	const q = (form.elements.namedItem('q') as HTMLInputElement).value;
	const box = $('.cs-map-hits');
	const f = bare(q);
	if (!f) { box.hidden = true; return; }
	let hits: [string, string, string][];
	if (where === 'n') {
		const pages: string[][] = await get('pages');
		hits = [...searchNodes(q).slice(0, 12).map((n): [string, string, string] => [`n/${n[0]}`, n[1], n[3]]), ...pages.filter((p) => fold(p[1]).includes(fold(q))).slice(0, 8).map((p): [string, string, string] => [`p/${p[0]}`, p[1], `記事、${p[0].slice(0, 10)}`])];
	} else {
		const list: [string, string, number][] = await get(`w-${where}`);
		const rank = ([w, g]: [string, string, number]) => { const b = bare(w); return b === f || g === q ? 0 : b.startsWith(f) ? 1 : g && g.includes(q) ? 2 : b.includes(f) ? 3 : 9; };
		hits = list.map((x) => [rank(x), x] as const).filter((x) => x[0] < 9).sort((a, b) => a[0] - b[0]).slice(0, 20).map(([, [w, g, n]]) => [`w/${where}/${w}`, w, glossed(g, n) ?? '']);
	}
	if ((form.elements.namedItem('q') as HTMLInputElement).value !== q) return;
	box.hidden = false;
	box.replaceChildren(...(hits.length ? hits.map(([to, name, sub]) => el('li', {}, el('a', { href: `#${to}`, onclick: () => { box.hidden = true; via = undefined; form.reset(); (form.elements.namedItem('where') as HTMLSelectElement).value = where; } }, name, el('small', {}, sub)))) : [el('li', {}, el('span', {}, '見つかりません。'))]));
}

// 全体の図
const cam = { x: 0, y: 0, k: 0 };
const off = new Set<string>();
const canvas = $<HTMLCanvasElement>('canvas');
let degree: number[] = [];
function paint() {
	const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
	if (!w || !index) return;
	canvas.width = w * dpr; canvas.height = h * dpr;
	const css = getComputedStyle(root);
	const color = (a: string) => css.getPropertyValue(`--m-${a}`).trim();
	const xs = index.nodes.map((n: any[]) => n[5]), ys = index.nodes.map((n: any[]) => n[6]);
	if (!cam.k) {
		const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
		Object.assign(cam, { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.min(w / (x1 - x0 + 120), h / (y1 - y0 + 80)) });
	}
	const g = canvas.getContext('2d')!;
	g.scale(dpr, dpr);
	const px = (i: number): [number, number] => [(xs[i] - cam.x) * cam.k + w / 2, (ys[i] - cam.y) * cam.k + h / 2];
	const on = (i: number) => !off.has(index.nodes[i][4]);
	g.lineWidth = 1;
	g.strokeStyle = css.getPropertyValue('--m-wire');
	g.beginPath();
	for (const [a, b] of index.edges) if (on(a) && on(b)) { g.moveTo(...px(a)); g.lineTo(...px(b)); }
	g.stroke();
	g.font = `12px ${css.fontFamily}`;
	g.textAlign = 'center';
	const taken: [number, number, number][] = [];
	const order = index.nodes.map((_: unknown, i: number) => i).sort((a: number, b: number) => degree[b] - degree[a]);
	for (const i of order) {
		if (!on(i)) continue;
		const [x, y] = px(i);
		if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
		const r = 2.5 + Math.sqrt(degree[i]);
		g.fillStyle = color(index.nodes[i][4]);
		g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
	}
	g.fillStyle = css.getPropertyValue('--sl-color-white');
	g.strokeStyle = css.getPropertyValue('--sl-color-black');
	g.lineWidth = 3;
	for (const i of order) {
		if (!on(i)) continue;
		const [x, y] = px(i);
		if (x < 0 || y < 0 || x > w || y > h) continue;
		const name = index.nodes[i][1], half = g.measureText(name).width / 2 + 4;
		if (taken.some(([a, b, c]) => Math.abs(a - x) < c + half && Math.abs(b - y) < 17)) continue;
		taken.push([x, y, half]);
		const ty = y - 5 - Math.sqrt(degree[i]);
		g.strokeText(name, x, ty); g.fillText(name, x, ty);
	}
}
const touches = new Map<number, [number, number]>();
let moved = 0;
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.offsetX, e.offsetY]); if (touches.size === 1) moved = 0; });
canvas.addEventListener('pointermove', (e) => {
	const was = touches.get(e.pointerId);
	if (!was) return;
	const others = [...touches].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
	const [dx, dy] = [e.offsetX - was[0], e.offsetY - was[1]];
	moved += Math.abs(dx) + Math.abs(dy);
	touches.set(e.pointerId, [e.offsetX, e.offsetY]);
	if (others[0]) { const d = (p: number[]) => Math.hypot(p[0] - others[0][0], p[1] - others[0][1]); zoom(d([e.offsetX, e.offsetY]) / (d(was) || 1), (e.offsetX + others[0][0]) / 2, (e.offsetY + others[0][1]) / 2); moved += 10; }
	else { cam.x -= dx / cam.k; cam.y -= dy / cam.k; }
	requestAnimationFrame(paint);
});
const up = (e: PointerEvent) => {
	const single = touches.size === 1 && moved < 8;
	if (touches.delete(e.pointerId) && single && e.type === 'pointerup') tap(e.offsetX, e.offsetY);
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
const zoom = (f: number, x: number, y: number) => {
	const k = Math.min(6, Math.max(0.12, cam.k * f));
	const [w, h] = [canvas.clientWidth, canvas.clientHeight];
	cam.x += (x - w / 2) * (1 / cam.k - 1 / k); cam.y += (y - h / 2) * (1 / cam.k - 1 / k); cam.k = k;
};
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); requestAnimationFrame(paint); }, { passive: false });
canvas.addEventListener('keydown', (e) => {
	const step = 60 / cam.k;
	const move: Record<string, () => void> = { ArrowLeft: () => { cam.x -= step; }, ArrowRight: () => { cam.x += step; }, ArrowUp: () => { cam.y -= step; }, ArrowDown: () => { cam.y += step; }, '+': () => zoom(1.3, canvas.clientWidth / 2, canvas.clientHeight / 2), '-': () => zoom(1 / 1.3, canvas.clientWidth / 2, canvas.clientHeight / 2) };
	if (move[e.key]) { e.preventDefault(); move[e.key](); paint(); }
});
function tap(x: number, y: number) {
	const [w, h] = [canvas.clientWidth, canvas.clientHeight];
	let best = 24, hit = -1;
	index.nodes.forEach((n: any[], i: number) => { if (off.has(n[4])) return; const d = Math.hypot((n[5] - cam.x) * cam.k + w / 2 - x, (n[6] - cam.y) * cam.k + h / 2 - y); if (d < best) { best = d; hit = i; } });
	if (hit < 0) return;
	via = undefined;
	const to = `#n/${index.nodes[hit][0]}`;
	if (location.hash === to) showTab('near'); else location.hash = to;
}
function showTab(tab: string) {
	for (const b of root.querySelectorAll<HTMLElement>('[data-tab]')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
	for (const p of root.querySelectorAll<HTMLElement>('[data-pane]')) p.hidden = p.dataset.pane !== tab;
	if (tab === 'all') paint(); else if (view) requestAnimationFrame(draw);
}

async function start() {
	try { index = await get('index'); } catch { $('.cs-map-detail').replaceChildren(el('p', { className: 'cs-warn' }, '地図のデータを読めませんでした。通信を確かめて、開き直してください。')); return; }
	index.nodes.forEach((n: any[], i: number) => nodeAt.set(n[0], i));
	degree = index.nodes.map(() => 0);
	for (const [a, b] of index.edges) { degree[a]++; degree[b]++; }
	const where = $<HTMLSelectElement>('select[name=where]');
	for (const [l, x] of Object.entries<any>(index.langs)) where.append(el('option', { value: l }, `${x.name}の言葉`));
	root.append(el('datalist', { id: 'cs-map-names' }, ...index.nodes.map((n: any[]) => el('option', { value: n[1] }))));
	document.querySelector('.cs-map-corpora')!.textContent = Object.values<any>(index.langs).map((x) => `${x.name} ${x.banks.join('、')}（約${Math.round(x.tokens / 1e4)}万語）`).join('、');
	$('.cs-map-areas').replaceChildren(...Object.entries<string>(index.areas).filter(([a]) => index.nodes.some((n: any[]) => n[4] === a)).map(([a, name]) => el('button', { type: 'button', className: a, ariaPressed: 'true', onclick: (e: Event) => { off.has(a) ? off.delete(a) : off.add(a); (e.currentTarget as HTMLElement).ariaPressed = String(!off.has(a)); paint(); } }, name)));
	for (const b of root.querySelectorAll<HTMLElement>('[data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab!));
	const form = $<HTMLFormElement>('.cs-map-find');
	form.addEventListener('input', () => void search());
	form.addEventListener('submit', (e) => { e.preventDefault(); const a = $<HTMLAnchorElement>('.cs-map-hits a'); if (a) a.click(); });
	where.addEventListener('change', () => { (form.elements.namedItem('q') as HTMLInputElement).placeholder = where.value === 'n' ? '例: 天照、有限体積法' : 'つづりか、日本語の意味'; });
	document.addEventListener('click', (e) => { if (!form.contains(e.target as Node)) $('.cs-map-hits').hidden = true; });
	addEventListener('hashchange', () => void open());
	addEventListener('resize', () => { if ($('[data-pane=all]').hidden) draw(); else paint(); });
	new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
	await open();
}
void start();
