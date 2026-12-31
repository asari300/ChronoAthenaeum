// Cloudflare 側の入口。ログイン済みの本人にだけサイトを返し、採点を WanderersStacks に書き込む。
// どの URL（workers.dev、プレビュー、独自ドメイン）でも、Access の署名を確かめられなければ何も返さない。
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { byteRange } from '../lib/range.mjs';
import { parseRating, ratingFile } from '../lib/rating-file.mjs';
import { mergeRating, normalizeRating, ratingPath, sameRating } from '../lib/rating-key.mjs';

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

async function readOne(github: GitHub, key: string) {
	const res = await github(`/contents/${ratingPath(key)}`);
	if (res.status === 404) return undefined;
	if (!res.ok) throw new Error(`GitHub から読めませんでした（${res.status}）`);
	const file = (await res.json()) as { sha: string; content: string };
	return { sha: file.sha, rating: parseRating(decode(file.content)) };
}

async function writeOne(github: GitHub, input: unknown) {
	const change = normalizeRating(input);
	for (let attempt = 0; attempt < 4; attempt++) {
		const old = await readOne(github, change.key);
		// 項目ごとに新しいほうを残す。1つの軸だけが届いても、ほかの軸やコメントは消えない。
		const rating = mergeRating(old?.rating, change);
		if (old && sameRating(old.rating, rating)) return old.rating;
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
	async fetch(request: Request, env: Env): Promise<Response> {
		const reason = await refusal(request, env);
		if (reason)
			return new Response(`このサイトは所有者だけが見られます。\n${reason}\n`, {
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
