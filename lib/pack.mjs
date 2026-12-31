// Cloudflare に置けるファイルの数には上限がある（無料の枠で1つの版に2万個）。ページは毎日増えるので、
// 古い日のページと、検索の細かいデータを、まとまりごとに1つのファイルに入れる。アドレスは変わらず、Worker が取り出して返す。
// ブラウザは関わらない。元のページは毎回のビルドで作り直すので、やめたいときは package.json の build から pack を外すだけでよい。
//
// 形: 先頭の8文字が目次の長さ（16進）、続いて目次の JSON { アドレス: [始まり, 長さ] }、そのあとに中身。

/** 新しいほうから、この日数はそのまま置く。よく開くページなので */
export const KEEP_DAYS = 45;
/** この数を超えたら、組み立てのときに知らせる */
export const WARN_FILES = 15000;
export const PACKS = '_pack';

/** アドレスから、入っているはずのまとまりの名前を決める。まとめないものは undefined。 */
export function packOf(pathname) {
	const day = /^\/(\d{4}-\d{2}-\d{2})\/(?:[a-z0-9-]+\/)*$/.exec(pathname);
	if (day) return `day-${day[1]}`;
	const fragment = /^\/pagefind\/fragment\/[a-z]+_([0-9a-f]{2})[0-9a-f]*\.pf_fragment$/.exec(pathname);
	return fragment ? `search-${fragment[1]}` : undefined;
}
export const packPath = (name) => `/${PACKS}/${name}.bin`;
export const packType = (name) => (name.startsWith('day-') ? 'text/html; charset=utf-8' : 'application/octet-stream');

/** @param {[string, Uint8Array][]} entries */
export function pack(entries) {
	const index = {};
	let at = 0;
	for (const [name, body] of entries) {
		index[name] = [at, body.byteLength];
		at += body.byteLength;
	}
	const head = new TextEncoder().encode(JSON.stringify(index));
	const out = new Uint8Array(8 + head.length + at);
	out.set(new TextEncoder().encode(head.length.toString(16).padStart(8, '0')));
	out.set(head, 8);
	at = 8 + head.length;
	for (const [, body] of entries) {
		out.set(body, at);
		at += body.byteLength;
	}
	return out;
}

/** @param {ArrayBuffer} buffer */
export function unpack(buffer, name) {
	const text = (from, to) => new TextDecoder().decode(new Uint8Array(buffer, from, to - from));
	const start = 8 + parseInt(text(0, 8), 16);
	const index = JSON.parse(text(8, start));
	if (!Object.hasOwn(index, name)) return undefined;
	const [at, length] = index[name];
	return new Uint8Array(buffer, start + at, length);
}
