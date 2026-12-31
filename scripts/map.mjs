// オントロジーマップの検査と、点の検索。
//   node scripts/map.mjs            検査して、数と、つながりの切れた集まりを出す
//   node scripts/map.mjs find ルー   名前か id で点を探す（about や links に書く id を調べる）
//   node scripts/map.mjs path amaterasu rostam   2つの点のあいだの道
import { checkMap, fold, loadOntology, readNodes } from '../lib/map.mjs';
import { readPages } from '../lib/stacks.mjs';

const [cmd, a, b] = process.argv.slice(2);
const { errors, nodes } = checkMap(readNodes(), cmd ? [] : readPages());
const byId = new Map(nodes.map((n) => [n.id, n]));
const next = new Map(nodes.map((n) => [n.id, []]));
for (const n of nodes) for (const l of n.links) { next.get(n.id)?.push(l.to); next.get(l.to)?.push(n.id); }
const reach = (from) => { const prev = new Map([[from, undefined]]); for (const x of prev.keys()) for (const y of next.get(x) ?? []) if (!prev.has(y)) prev.set(y, x); return prev; };

if (cmd === 'find') {
	const f = fold(a ?? '');
	for (const n of nodes) if ([n.id, n.ja, ...n.names].some((x) => fold(x).includes(f))) console.log(`${n.id}  ${n.ja}（${n.field}）`);
} else if (cmd === 'path') {
	const prev = reach(a);
	const out = [];
	for (let x = b; x && prev.has(x); x = prev.get(x)) out.unshift(`${byId.get(x).ja}（${x}）`);
	console.log(out.join(' → ') || 'つながっていません');
} else {
	for (const e of errors) console.error(e);
	const left = new Set(byId.keys());
	const parts = [];
	while (left.size) { const got = [...reach(left.values().next().value).keys()]; got.forEach((x) => left.delete(x)); parts.push(got); }
	parts.sort((x, y) => y.length - x.length);
	const o = loadOntology();
	const count = (s) => nodes.flatMap((n) => n.links).filter((l) => l.status === s).length;
	console.log(`点 ${nodes.length}、線 ${nodes.reduce((n, x) => n + x.links.length, 0)}（${Object.keys(o.status).map((s) => `${s} ${count(s)}`).join('、')}）、集まり ${parts.length}`);
	for (const p of parts.slice(1)) console.log(`  ほかとつながっていない: ${p.slice(0, 8).join('、')}`);
	if (errors.length) process.exit(1);
}
