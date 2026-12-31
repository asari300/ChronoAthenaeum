// オントロジーマップの点と線。中身は WanderersStacks/map/nodes/**/*.yaml、種類の定義は collect/ontology.yaml。
// 出典のある線（書いた人が確かめたもの）と、計算した線（近さ、よく一緒に使う語）は、最後まで別に扱う。
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import { parse } from 'yaml';
import { ROOT, STACKS } from './stacks.mjs';

export const loadOntology = () => parse(fs.readFileSync(path.join(ROOT, 'collect/ontology.yaml'), 'utf8'));

const text = z.string().trim().min(1).regex(/^[^\n]*$/, '1行で書いてください');
const url = z.string().regex(/^https:\/\/[^\s<>"']+$/, 'https:// で始まる URL にしてください');
const source = z.object({ title: text, url }).strict();
export const LANGS = { en: '英語', de: 'ドイツ語', fr: 'フランス語', es: 'スペイン語', ru: 'ロシア語', tr: 'トルコ語', el: '現代ギリシャ語', grc: '古典ギリシャ語', ja: '日本語' };

const nodeSchema = (o) =>
	z
		.object({
			id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'id は小文字の英数字とハイフンです'),
			type: z.enum(Object.keys(o.types)),
			ja: text,
			/** 原語の名前、別名、略称。記事のタグとの照合にも使う */
			names: z.array(text).default([]),
			field: text,
			note: text,
			source,
			/** 言葉の地図への入口。例: grc:ἥλιος */
			words: z.array(z.string().regex(new RegExp(`^(${Object.keys(LANGS).join('|')}):\\S+$`))).default([]),
			links: z
				.array(
					z
						.object({ rel: z.enum(Object.keys(o.relations)), to: z.string(), status: z.enum(Object.keys(o.status)), note: text, sources: z.array(source).min(1) })
						.strict(),
				)
				.default([]),
		})
		.strict();

export function readNodes(stacks = STACKS) {
	const dir = path.join(stacks, 'map/nodes');
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir, { recursive: true })
		.map(String)
		.filter((f) => f.endsWith('.yaml'))
		.sort()
		.flatMap((f) => {
			const file = path.posix.join('map/nodes', f.replaceAll('\\', '/'));
			try {
				return [parse(fs.readFileSync(path.join(stacks, file), 'utf8')) ?? []].flat().map((data) => ({ file, data }));
			} catch (e) {
				return [{ file, error: e.message }];
			}
		});
}

/** 形、重なり、行き先の無い線、孤立した点を確かめる。 */
export function checkMap(entries, pages = [], ontology = loadOntology()) {
	const schema = nodeSchema(ontology);
	const errors = [];
	const nodes = new Map();
	for (const { file, data, error } of entries) {
		const fail = (m) => errors.push(`${file}: ${data?.id ? `${data.id}: ` : ''}${m}`);
		if (error) { fail(`YAML を読めません: ${error}`); continue; }
		const r = schema.safeParse(data);
		if (!r.success) { for (const i of r.error.issues) fail(`${i.path.join('.')}: ${i.message}`); continue; }
		if (nodes.has(r.data.id)) fail(`同じ id の点が ${nodes.get(r.data.id).file} にもあります`);
		else nodes.set(r.data.id, { ...r.data, file });
	}
	const linked = new Set();
	const seen = new Set();
	for (const n of nodes.values())
		for (const l of n.links) {
			const at = `${n.file}: ${n.id}:`;
			if (l.to === n.id) errors.push(`${at} 自分につながっています`);
			else if (!nodes.has(l.to)) errors.push(`${at} つなぐ先 ${l.to} がありません`);
			linked.add(n.id).add(l.to);
			const both = ontology.relations[l.rel].out === ontology.relations[l.rel].in;
			const key = `${l.rel} ${(both ? [n.id, l.to].sort() : [n.id, l.to]).join(' ')}`;
			if (seen.has(key)) errors.push(`${at} ${l.to} への ${l.rel} の線が2本あります`);
			seen.add(key);
		}
	for (const n of nodes.values()) if (!linked.has(n.id)) errors.push(`${n.file}: ${n.id}: 線が1本もありません`);
	for (const p of pages) for (const id of p.data?.about ?? []) if (!nodes.has(id)) errors.push(`${p.file}: about: 地図に ${id} がありません`);
	return { errors, nodes: [...nodes.values()] };
}

export const areaOf = (field, ontology) => Object.keys(ontology.areas).find((a) => ontology.areas[a].fields.some((f) => field.includes(f))) ?? 'other';

/** 照合用の名前。大文字小文字と全角半角の違いをならす。 */
export const fold = (s) => s.normalize('NFKC').toLowerCase().trim();

/** 記事と点を結ぶ。about は書いた人の指定、tag はタグの一致、text は題と要約に名前が出てくること。 */
export function aboutLinks(nodes, pages) {
	const byName = new Map();
	for (const n of nodes) for (const name of [n.ja, ...n.names]) if (!byName.has(fold(name))) byName.set(fold(name), n.id);
	const inText = [...byName].filter(([name]) => (/^[\x00-\x7f]+$/.test(name) ? name.length >= 5 : name.length >= 3));
	const latin = new Map(inText.map(([name]) => [name, /^[\x00-\x7f]+$/.test(name) ? new RegExp(`(?<![a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`) : undefined]));
	const out = [];
	for (const p of pages) {
		const how = new Map();
		for (const id of p.about ?? []) how.set(id, 'about');
		for (const t of p.tags ?? []) { const id = byName.get(fold(t)); if (id && !how.has(id)) how.set(id, 'tag'); }
		const line = fold(`${p.title}\n${p.summary ?? ''}`);
		for (const [name, id] of inText) if (!how.has(id) && (latin.get(name)?.test(line) ?? line.includes(name))) how.set(id, 'text');
		for (const [id, by] of how) out.push({ page: p.id, node: id, by });
	}
	return out;
}

/** 文章の近さ。言葉の回数を、珍しさで重み付けしたベクトルのコサイン類似度。 */
export function similarPages(docs, { top = 6, least = 0.18, terms = 60 } = {}) {
	const df = new Map();
	for (const d of docs) for (const [w] of d.words) df.set(w, (df.get(w) ?? 0) + 1);
	const index = new Map();
	const vecs = docs.map((d, i) => {
		const v = d.words
			.filter(([w]) => df.get(w) > 1)
			.map(([w, n]) => [w, (1 + Math.log(n)) * Math.log(docs.length / df.get(w))])
			.sort((a, b) => b[1] - a[1])
			.slice(0, terms);
		const len = Math.hypot(...v.map(([, x]) => x)) || 1;
		return v.map(([w, x]) => {
			(index.get(w) ?? index.set(w, []).get(w)).push([i, x / len]);
			return [w, x / len];
		});
	});
	return docs.map((d, i) => {
		const sum = new Map();
		for (const [w, x] of vecs[i]) for (const [j, y] of index.get(w)) if (j !== i) sum.set(j, (sum.get(j) ?? 0) + x * y);
		return [...sum]
			.filter(([, s]) => s >= least)
			.sort((a, b) => b[1] - a[1] || docs[a[0]].id.localeCompare(docs[b[0]].id))
			.slice(0, top)
			.map(([j, s]) => [docs[j].id, Math.round(s * 100)]);
	});
}

/** 全体図の位置。つながっている点どうしは引き合い、ほかは離れる。同じ中身なら、いつも同じ図になる。 */
export function layout(nodes, edges, areas) {
	const names = Object.keys(areas);
	const pos = nodes.map((n, i) => {
		const a = (names.indexOf(n.area) / names.length) * Math.PI * 2;
		const b = i * 2.399963;
		const r = 40 + 9 * Math.sqrt(i);
		return [Math.cos(a) * 420 + Math.cos(b) * r, Math.sin(a) * 420 + Math.sin(b) * r];
	});
	const rounds = Math.min(320, Math.ceil(9e7 / Math.max(1, nodes.length ** 2)));
	const degree = nodes.map(() => 0);
	for (const [a, b] of edges) { degree[a]++; degree[b]++; }
	for (let t = 0; t < rounds; t++) {
		const heat = 26 * (1 - t / rounds) + 0.5;
		const move = pos.map(([x, y]) => [-x * 0.012, -y * 0.012]);
		for (let i = 0; i < pos.length; i++)
			for (let j = i + 1; j < pos.length; j++) {
				const dx = pos[i][0] - pos[j][0], dy = pos[i][1] - pos[j][1];
				const d2 = dx * dx + dy * dy + 0.01;
				if (d2 > 160000) continue;
				const f = 900 / d2;
				move[i][0] += dx * f; move[i][1] += dy * f; move[j][0] -= dx * f; move[j][1] -= dy * f;
			}
		for (const [a, b] of edges) {
			const dx = pos[b][0] - pos[a][0], dy = pos[b][1] - pos[a][1];
			const f = 0.09 / Math.sqrt(Math.min(degree[a], degree[b]) || 1);
			move[a][0] += dx * f; move[a][1] += dy * f; move[b][0] -= dx * f; move[b][1] -= dy * f;
		}
		move.forEach(([x, y], i) => {
			const len = Math.hypot(x, y) || 1;
			const s = Math.min(len, heat) / len;
			pos[i][0] += x * s; pos[i][1] += y * s;
		});
	}
	return pos.map(([x, y]) => [Math.round(x), Math.round(y)]);
}

// 言葉。WanderersStacks/map/words/<言語>.jsonl は lab/map/words.py が作る（1行1語）
export function readWords(stacks = STACKS) {
	const dir = path.join(stacks, 'map/words');
	const lines = (l) => {
		const f = path.join(dir, `${l}.jsonl`);
		return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)) : [];
	};
	const about = path.join(dir, 'about.json');
	return { about: fs.existsSync(about) ? JSON.parse(fs.readFileSync(about, 'utf8')) : {}, words: Object.fromEntries(Object.keys(LANGS).map((l) => [l, lines(l)])) };
}

/** ブラウザに渡す分け方。1つのファイルに入れる数を決め、ページもファイルも増やしすぎない。 */
export const PER_FILE = { words: 250, nodes: 60, pages: 150 };
export const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
