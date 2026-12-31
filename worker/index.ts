// Cloudflare 側の入口。ログイン済みの本人にだけサイトを返し、採点と学習の進み具合を WanderersStacks に書き込む。
// どの URL（workers.dev、プレビュー、独自ドメイン）でも、Access の署名を確かめられなければ何も返さない。
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { packOf, packPath, packType, unpack } from '../lib/pack.mjs';
import { byteRange } from '../lib/range.mjs';
import { keyOfFile } from '../lib/progress.mjs';
import { parseRating, ratingFile } from '../lib/rating-file.mjs';
import { mergeRating, normalizeRating, ratingPath, sameRating } from '../lib/rating-key.mjs';
import { byFile, isStudyFile, mergeStudy, normalizeStudy, parseStudy, pickStudy, studyFile } from '../lib/study.mjs';

export interface Env {
	ASSETS: { fetch: typeof fetch };
	/** https://<チーム名>.cloudflareaccess.com */
	TEAM_DOMAIN?: string;
	/** Access アプリケーションの AUD タグ */
	POLICY_AUD?: string;
	/** 見てよい人のメールアドレス */
	ALLOWED_EMAIL?: string;
	/** WanderersStacks だけに Contents の読み書きを許した fine-grained token */
	GITHUB_TOKEN?: string;
	/** 所有者/WanderersStacks。無ければ DEFAULT_REPO */
	STACKS_REPO?: string;
}

const DEFAULT_REPO = 'asari300/WanderersStacks';
const SECURITY = {
	'cache-control': 'private, no-cache',
	'x-robots-tag': 'noindex, nofollow',
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'no-referrer',
	'x-frame-options': 'SAMEORIGIN',
};
const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { ...SECURITY, 'content-type': 'application/json; charset=utf-8' } });

let keys: { domain: string; get: JWTVerifyGetKey } | undefined;

/** 「チーム名」「チーム名.cloudflareaccess.com」「https:// から始まる形」のどれで入れても同じに扱う。 */
function teamDomain(value: string): string | undefined {
	const host = value.trim().replace(/^https:\/\//i, '').replace(/\/+$/, '').toLowerCase();
	const full = host.includes('.') ? host : `${host}.cloudflareaccess.com`;
	return /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(full) ? `https://${full}` : undefined;
}

/**
 * 本人なら undefined、そうでなければ開けない理由を返す。
 * 静的ファイル（assets）を持つ Worker には ctx.access が渡らないので、Access が付ける署名を自分で確かめる。
 * https://developers.cloudflare.com/workers/configuration/cloudflare-access/
 * 理由には設定の名前だけを書き、値は書かない。メールアドレスの違いは、署名が正しいときだけ伝える。
 */
export async function refusal(request: Request, env: Env, getKey?: JWTVerifyGetKey): Promise<string | undefined> {
	const token = request.headers.get('cf-access-jwt-assertion');
	if (!token) return 'Cloudflare Access のログインを通っていません。';
	const missing = (['TEAM_DOMAIN', 'POLICY_AUD', 'ALLOWED_EMAIL'] as const).filter((name) => !env[name]?.trim());
	if (missing.length) return `Worker の Secret が足りません: ${missing.join('、')}`;
	const issuer = teamDomain(env.TEAM_DOMAIN!);
	if (!issuer) return 'TEAM_DOMAIN の形が正しくありません。';
	let email: unknown;
	try {
		if (!getKey) {
			if (keys?.domain !== issuer) keys = { domain: issuer, get: createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`)) };
			getKey = keys.get;
		}
		({ email } = (await jwtVerify(token, getKey, { issuer, audience: env.POLICY_AUD!.trim() })).payload);
	} catch (error) {
		const { code, claim } = error as { code?: string; claim?: string };
		if (code === 'ERR_JWT_EXPIRED') return 'ログインの期限が切れています。開き直してください。';
		if (claim === 'aud') return 'ログインの署名を確かめられません。POLICY_AUD が Access のアプリケーションと合っていません。';
		return 'ログインの署名を確かめられません。TEAM_DOMAIN を確かめてください。';
	}
	if (typeof email !== 'string' || email.toLowerCase() !== env.ALLOWED_EMAIL!.trim().toLowerCase())
		return 'ログインしたメールアドレスが ALLOWED_EMAIL と違います。';
	return undefined;
}

type GitHub = (path: string, init?: RequestInit) => Promise<Response>;

const decode = (base64: string) =>
	new TextDecoder().decode(Uint8Array.from(atob(base64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const encode = (text: string) => {
	let binary = '';
	for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
	return btoa(binary);
};

async function readFile(github: GitHub, path: string) {
	const res = await github(`/contents/${path}`);
	if (res.status === 404) return undefined;
	if (!res.ok) throw new Error(`GitHub から読めませんでした（${res.status}）`);
	const file = (await res.json()) as { sha: string; content: string };
	return { sha: file.sha, text: decode(file.content) };
}

/** 読んで、合わせて、書く。ほかの書き込みと重なったら、読み直してやり直す。変わらなければ書かない。 */
async function updateFile(github: GitHub, path: string, message: string, change: (text?: string) => string): Promise<string> {
	for (let attempt = 0; attempt < 4; attempt++) {
		const old = await readFile(github, path);
		const text = change(old?.text);
		if (text === old?.text) return text;
		const res = await github(`/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message, content: encode(text), sha: old?.sha }) });
		if (res.ok) return text;
		if (res.status !== 409 && res.status !== 422) throw new Error(`GitHub に書き込めませんでした（${res.status}）`);
		await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
	}
	throw new Error('ほかの書き込みと重なりました');
}

/** API ごとの、読み方と書き方。 */
type Api = { read: (github: GitHub, url: URL, env: Env) => Promise<unknown>; write: (github: GitHub, body: any) => Promise<unknown> };

/** 1回の要求で GitHub から読む採点の数。無料の枠では、1回に外へ出せる通信が50までなので */
const RATINGS_PER_READ = 40;
/** サイトを組み立てたあとに変わった採点だけを返す。組み立てたときの目印（/data/days.json）と、いまの一覧を比べる。 */
async function changedRatings(github: GitHub, url: URL, env: Env) {
	const from = Math.max(0, Number(url.searchParams.get('from')) || 0);
	const [tree, built] = await Promise.all([github('/git/trees/HEAD:ratings/items?recursive=1'), env.ASSETS.fetch(new Request(new URL('/data/days.json', url)))]);
	if (tree.status === 404) return { ratings: [] };
	if (!tree.ok) throw new Error(`GitHub から読めませんでした（${tree.status}）`);
	const known = built.ok ? ((await built.json()) as { files: Record<string, string> }).files : {};
	const changed = ((await tree.json()) as { tree: { path: string; type: string; sha: string }[] }).tree
		.filter((f) => f.type === 'blob' && keyOfFile(f.path) && known[keyOfFile(f.path)!] !== f.sha)
		.reverse(); // 新しい日付を先に
	const part = await Promise.all(
		changed.slice(from, from + RATINGS_PER_READ).map(async (f) => {
			const res = await github(`/git/blobs/${f.sha}`);
			if (!res.ok) return undefined;
			try {
				return parseRating(decode(((await res.json()) as { content: string }).content));
			} catch {
				return undefined; // 読めない1件のために、ほかを止めない
			}
		}),
	);
	const next = from + RATINGS_PER_READ;
	return { ratings: part.filter((r) => r !== undefined), ...(next < changed.length ? { next } : {}) };
}

const ratings: Api = {
	async read(github, url, env) {
		const key = url.searchParams.get('key');
		if (key === null) return changedRatings(github, url, env);
		const found = key ? await readFile(github, ratingPath(key)) : undefined;
		return { ratings: found ? [parseRating(found.text)] : [] };
	},
	async write(github, body) {
		const change = normalizeRating(body);
		// 項目ごとに新しいほうを残す。1つの軸だけが届いても、ほかの軸やコメントは消えない。
		const text = await updateFile(github, ratingPath(change.key), '採点を保存', (old) => {
			const before = old === undefined ? undefined : parseRating(old);
			const rating = mergeRating(before, change);
			return before && sameRating(before, rating) ? old! : ratingFile(rating);
		});
		return { rating: parseRating(text) };
	},
};

const study: Api = {
	async read(github) {
		const res = await github('/contents/study');
		if (res.status === 404) return { study: {} };
		if (!res.ok) throw new Error(`GitHub から読めませんでした（${res.status}）`);
		const paths = ((await res.json()) as { path: string }[]).map((f) => f.path).filter(isStudyFile);
		const files = await Promise.all(paths.map((path) => readFile(github, path)));
		return { study: Object.assign({}, ...files.map((f) => (f ? parseStudy(f.text) : {}))) };
	},
	async write(github, body) {
		const saved = {};
		for (const [path, change] of Object.entries(byFile(normalizeStudy(body?.study)))) {
			// カードごとに、あとで答えたほうを残す。
			const text = await updateFile(github, path, '学習の進み具合を保存', (old) => studyFile(mergeStudy(old === undefined ? {} : parseStudy(old), change)));
			Object.assign(saved, pickStudy(parseStudy(text), change));
		}
		return { study: saved };
	},
};

const APIS: Record<string, Api> = { '/api/ratings': ratings, '/api/study': study };

export async function handleApi(request: Request, env: Env): Promise<Response> {
	const url = new URL(request.url);
	const api = APIS[url.pathname]!;
	const repo = env.STACKS_REPO || DEFAULT_REPO;
	if (!env.GITHUB_TOKEN) return json(503, { error: '保存先がまだ設定されていません' });
	const github: GitHub = (path, init) =>
		fetch(`https://api.github.com/repos/${repo}${path}`, {
			...init,
			headers: {
				accept: 'application/vnd.github+json',
				authorization: `Bearer ${env.GITHUB_TOKEN}`,
				'user-agent': 'chrono-athenaeum',
				'x-github-api-version': '2022-11-28',
			},
		});
	try {
		if (request.method === 'GET') return json(200, await api.read(github, url, env));
		if (request.method !== 'PUT') return json(405, { error: '使えない操作です' });
		// ログイン済みのブラウザを、よそのページから操作されないようにする。
		if (request.headers.get('origin') !== url.origin) return json(403, { error: 'このアドレスからは使えません' });
		if (!/^application\/json\b/.test(request.headers.get('content-type') ?? '')) return json(415, { error: 'JSON で送ってください' });
		const body = await request.text();
		if (body.length > 32768) return json(413, { error: '大きすぎます' });
		return json(200, await api.write(github, JSON.parse(body)));
	} catch (error) {
		return json(400, { error: error instanceof Error ? error.message : '保存できませんでした' });
	}
}

/** 古い日のページと検索のデータは、まとめて置いてある（lib/pack.mjs）。新しい日は、ふつうのファイルを先に見る。 */
export async function readAsset(request: Request, env: Env): Promise<Response> {
	const url = new URL(request.url);
	const bare = /^\/\d{4}-\d{2}-\d{2}(\/[a-z0-9-]+)*$/.test(url.pathname);
	const pathname = bare ? `${url.pathname}/` : url.pathname;
	const name = ['GET', 'HEAD'].includes(request.method) ? packOf(pathname) : undefined;
	const plain = name?.startsWith('search-') ? undefined : await env.ASSETS.fetch(request);
	if (!name || (plain && plain.status !== 404)) return plain!;
	const pack = await env.ASSETS.fetch(new Request(new URL(packPath(name), url)));
	const body = pack.status === 200 ? unpack(await pack.arrayBuffer(), pathname) : undefined;
	if (!body) return plain ?? env.ASSETS.fetch(request);
	if (bare) return new Response(null, { status: 307, headers: { location: pathname } });
	return new Response(request.method === 'HEAD' ? null : body, { headers: { 'content-type': packType(name) } });
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const reason = await refusal(request, env);
		if (reason)
			return new Response(`このサイトは所有者だけが見られます。\n${reason}\n`, {
				status: 403,
				headers: { ...SECURITY, 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' },
			});
		const { pathname } = new URL(request.url);
		if (Object.hasOwn(APIS, pathname)) return handleApi(request, env);
		const res = await readAsset(request, env);
		const headers = new Headers(res.headers);
		for (const [k, v] of Object.entries(SECURITY)) headers.set(k, v);
		if (pathname.startsWith('/_astro/')) headers.set('cache-control', 'private, max-age=31536000, immutable');
		if (pathname.endsWith('.mp4') && res.status === 200) {
			headers.set('accept-ranges', 'bytes');
			if (request.headers.has('range')) {
				const body = await res.arrayBuffer();
				const range = byteRange(request.headers.get('range'), body.byteLength);
				headers.delete('content-length');
				if (range === null) return new Response(null, { status: 416, headers: { ...SECURITY, 'content-range': `bytes */${body.byteLength}` } });
				if (!range) return new Response(body, { status: 200, headers });
				headers.set('content-range', `bytes ${range.start}-${range.end}/${body.byteLength}`);
				return new Response(body.slice(range.start, range.end + 1), { status: 206, headers });
			}
		}
		return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
	},
};
