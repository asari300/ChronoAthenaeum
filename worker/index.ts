// Cloudflare 側の入口。ログイン済みの本人にだけサイトを返し、採点を WanderersStacks に書き込む。
// どの URL（workers.dev、プレビュー、独自ドメイン）でも、Access の署名を確かめられなければ何も返さない。
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { byteRange } from '../lib/range.mjs';
import { newer, normalizeRating, parseRating, ratingFile, ratingPath } from '../lib/rating-key.mjs';

export interface Env {
	ASSETS: { fetch: typeof fetch };
	/** https://<チーム名>.cloudflareaccess.com。下の Context.access が使えないときだけ要る */
	TEAM_DOMAIN?: string;
	/** Access アプリケーションの AUD タグ。TEAM_DOMAIN と組で使う */
	POLICY_AUD?: string;
	/** 見てよい人のメールアドレス */
	ALLOWED_EMAIL?: string;
	/** WanderersStacks だけに Contents の読み書きを許した fine-grained token */
	GITHUB_TOKEN?: string;
	/** 所有者/WanderersStacks。無ければ DEFAULT_REPO */
	STACKS_REPO?: string;
}

/** Worker に付けた Access を通った要求にだけ、Cloudflare が access を入れる。要求の側からは作れない。 */
interface Context {
	access?: { aud?: string; getIdentity(): Promise<{ email?: string } | undefined> };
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

export async function isOwner(request: Request, env: Env, ctx?: Context, getKey?: JWTVerifyGetKey): Promise<boolean> {
	const { TEAM_DOMAIN, POLICY_AUD, ALLOWED_EMAIL } = env;
	const allowed = (email: unknown) => !!ALLOWED_EMAIL && typeof email === 'string' && email.toLowerCase() === ALLOWED_EMAIL.trim().toLowerCase();
	if (ctx?.access) {
		try {
			if (allowed((await ctx.access.getIdentity())?.email)) return true;
		} catch {
			// 本人の情報を取れなかった。下の署名で確かめる
		}
	}
	const token = request.headers.get('cf-access-jwt-assertion');
	if (!TEAM_DOMAIN || !POLICY_AUD || !ALLOWED_EMAIL || !token) return false;
	try {
		if (!getKey) {
			if (keys?.domain !== TEAM_DOMAIN)
				keys = { domain: TEAM_DOMAIN, get: createRemoteJWKSet(new URL(`${TEAM_DOMAIN}/cdn-cgi/access/certs`)) };
			getKey = keys.get;
		}
		const { payload } = await jwtVerify(token, getKey, { issuer: TEAM_DOMAIN, audience: POLICY_AUD });
		return allowed(payload.email);
	} catch {
		return false;
	}
}

type GitHub = (path: string, init?: RequestInit) => Promise<Response>;

const decode = (base64: string) =>
	new TextDecoder().decode(Uint8Array.from(atob(base64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const encode = (text: string) => {
	let binary = '';
	for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
	return btoa(binary);
};

async function readOne(github: GitHub, key: string) {
	const res = await github(`/contents/${ratingPath(key)}`);
	if (res.status === 404) return undefined;
	if (!res.ok) throw new Error(`GitHub から読めませんでした（${res.status}）`);
	const file = (await res.json()) as { sha: string; content: string };
	return { sha: file.sha, rating: parseRating(decode(file.content)) };
}

async function writeOne(github: GitHub, input: unknown) {
	const rating = normalizeRating(input);
	for (let attempt = 0; attempt < 4; attempt++) {
		const old = await readOne(github, rating.key);
		// 古い端末の未送信分が、新しい採点を上書きしないようにする。
		if (old && newer(old.rating, rating) !== rating) return old.rating;
		const res = await github(`/contents/${ratingPath(rating.key)}`, {
			method: 'PUT',
			body: JSON.stringify({ message: '採点を保存', content: encode(ratingFile(rating)), sha: old?.sha }),
		});
		if (res.ok) return rating;
		if (res.status !== 409 && res.status !== 422) throw new Error(`GitHub に書き込めませんでした（${res.status}）`);
		await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); // ほかの書き込みと重なった
	}
	throw new Error('ほかの書き込みと重なりました');
}

export async function handleRatings(request: Request, env: Env): Promise<Response> {
	const repo = env.STACKS_REPO || DEFAULT_REPO;
	if (!env.GITHUB_TOKEN) return json(503, { error: '採点の保存先がまだ設定されていません' });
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
	const url = new URL(request.url);
	try {
		if (request.method === 'GET') {
			const key = url.searchParams.get('key');
			const found = key ? await readOne(github, key) : undefined;
			return json(200, { ratings: found ? [found.rating] : [] });
		}
		if (request.method !== 'PUT') return json(405, { error: '使えない操作です' });
		// ログイン済みのブラウザを、よそのページから操作されないようにする。
		if (request.headers.get('origin') !== url.origin) return json(403, { error: 'このアドレスからは使えません' });
		if (!/^application\/json\b/.test(request.headers.get('content-type') ?? '')) return json(415, { error: 'JSON で送ってください' });
		const body = await request.text();
		if (body.length > 32768) return json(413, { error: '大きすぎます' });
		return json(200, { rating: await writeOne(github, JSON.parse(body)) });
	} catch (error) {
		return json(400, { error: error instanceof Error ? error.message : '保存できませんでした' });
	}
}

export default {
	async fetch(request: Request, env: Env, ctx?: Context): Promise<Response> {
		if (!(await isOwner(request, env, ctx)))
			return new Response('このサイトは所有者だけが見られます。', {
				status: 403,
				headers: { ...SECURITY, 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' },
			});
		const { pathname } = new URL(request.url);
		if (pathname === '/api/ratings') return handleRatings(request, env);
		const res = await env.ASSETS.fetch(request);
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
