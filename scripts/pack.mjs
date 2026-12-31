// 組み立てたサイト（dist）の、古い日のページと検索の細かいデータをまとめる。理由と形は lib/pack.mjs。
//   node scripts/pack.mjs [dist の場所]
import fs from 'node:fs';
import path from 'node:path';
import { KEEP_DAYS, PACKS, WARN_FILES, pack, packOf, packPath } from '../lib/pack.mjs';
import { ROOT } from '../lib/stacks.mjs';

export function packSite(dist, { keep = KEEP_DAYS } = {}) {
	const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name)) : []);
	const days = fs.readdirSync(dist).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
	const groups = new Map();
	for (const file of [...days.slice(0, Math.max(0, days.length - keep)).map((d) => path.join(dist, d)), path.join(dist, 'pagefind/fragment')].flatMap(files)) {
		const url = `/${path.relative(dist, file).split(path.sep).join('/')}`.replace(/\/index\.html$/, '/');
		const name = packOf(url);
		if (name) (groups.get(name) ?? groups.set(name, []).get(name)).push([url, file]);
	}
	fs.mkdirSync(path.join(dist, PACKS), { recursive: true });
	for (const [name, list] of groups) {
		list.sort(([a], [b]) => (a < b ? -1 : 1)); // 中身が同じなら同じファイルになり、送り直さずに済む
		fs.writeFileSync(path.join(dist, packPath(name)), pack(list.map(([url, file]) => [url, fs.readFileSync(file)])));
		for (const [, file] of list) fs.rmSync(file);
	}
	for (const d of days) if (groups.has(`day-${d}`) && !files(path.join(dist, d)).length) fs.rmSync(path.join(dist, d), { recursive: true });
	return { packed: [...groups.values()].reduce((n, l) => n + l.length, 0), packs: groups.size, files: files(dist).length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const r = packSite(path.resolve(process.argv[2] ?? path.join(ROOT, 'dist')));
	console.log(`${r.packed} 個のファイルを ${r.packs} 個にまとめました。サイト全体で ${r.files} 個です`);
	if (r.files > WARN_FILES) console.warn(`注意: ファイルが ${WARN_FILES} 個を超えました。Cloudflare の無料の枠は1つの版に2万個までです。lib/pack.mjs の KEEP_DAYS を減らしてください`);
}
