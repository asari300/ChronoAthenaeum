import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import worker, { handleRatings, refusal } from '../worker/index.ts';

const KEY = '2026-12-31/llm-news/example';
const env = {
	TEAM_DOMAIN: 'https://team.cloudflareaccess.com', POLICY_AUD: 'aud', ALLOWED_EMAIL: 'me@example.com',
	GITHUB_TOKEN: 'test-token', STACKS_REPO: 'owner/stacks',
	ASSETS: { fetch: async () => new Response('private page') },
};
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: 'RS256' }] });
const sign = (claims = {}, { aud = 'aud', iss = env.TEAM_DOMAIN, exp = '5m', key = privateKey } = {}) =>
	new SignJWT({ email: 'me@example.com', ...claims }).setProtectedHeader({ alg: 'RS256' }).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(key);
const withToken = (token) => new Request('https://x.example/', { headers: token ? { 'cf-access-jwt-assertion': token } : {} });

test('本人だけを通し、開けない理由を値なしで伝える', async () => {
	const why = async (token, over = {}) => refusal(withToken(token), { ...env, ...over }, jwks);
	assert.equal(await why(await sign()), undefined);
	assert.equal(await why(await sign({ email: 'Me@Example.com' })), undefined);
	for (const form of ['team', 'team.cloudflareaccess.com', ' https://team.cloudflareaccess.com/ ']) assert.equal(await why(await sign(), { TEAM_DOMAIN: form }), undefined, form);
	const other = await generateKeyPair('RS256');
	const cases = [
		[undefined, {}, /ログインを通っていません/],
		['x.y.z', {}, /TEAM_DOMAIN/],
		[await sign({}, { key: other.privateKey }), {}, /TEAM_DOMAIN/],
		[await sign({}, { iss: 'https://evil.example' }), {}, /TEAM_DOMAIN/],
		[await sign({}, { aud: 'other' }), {}, /POLICY_AUD/],
		[await sign({}, { exp: Math.floor(Date.now() / 1000) - 600 }), {}, /期限/],
		[await sign({ email: 'other@example.com' }), {}, /ALLOWED_EMAIL と違います/],
		[await sign({ email: undefined }), {}, /ALLOWED_EMAIL と違います/],
		[await sign(), { TEAM_DOMAIN: 'https://evil.example' }, /形が正しくありません/],
		...['TEAM_DOMAIN', 'POLICY_AUD', 'ALLOWED_EMAIL'].map((name) => [null, { [name]: undefined }, new RegExp(`足りません: ${name}$`)]),
	];
	for (const [token, over, expected] of cases) {
		const reason = await why(token === null ? await sign() : token, over);
		assert.match(reason, expected);
		assert.doesNotMatch(reason, /example\.com|test-token/);
	}
	// 署名が正しくないうちは、メールアドレスの合否を伝えない
	assert.doesNotMatch(await why(await sign({ email: 'other@example.com' }, { key: other.privateKey })), /ALLOWED_EMAIL/);
});

test('設定前やログイン前は、どのページも中身を返さない', async () => {
	for (const path of ['/', '/2026-12-31/', '/_astro/a.css', '/api/ratings', '/anki/all.txt']) {
		const res = await worker.fetch(new Request(`https://x.example${path}`), { ASSETS: env.ASSETS });
		assert.equal(res.status, 403, path);
		assert.doesNotMatch(await res.text(), /private/);
	}
});

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test('採点を GitHub に書き、重なったら読み直す', async () => {
	let file;
	let conflicts = 1;
	const calls = [];
	globalThis.fetch = async (url, init = {}) => {
		calls.push([init.method ?? 'GET', String(url)]);
		assert.equal(init.headers.authorization, 'Bearer test-token');
		if (init.method !== 'PUT') return file ? Response.json(file) : new Response('{}', { status: 404 });
		if (conflicts-- > 0) return new Response('{}', { status: 409 });
		const body = JSON.parse(init.body);
		assert.equal(body.sha, file?.sha);
		file = { sha: 'a'.repeat(64), content: body.content };
		return Response.json({});
	};
	const put = (body, headers = {}) =>
		handleRatings(new Request('https://x.example/api/ratings', { method: 'PUT', headers: { origin: 'https://x.example', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), env);
	assert.equal((await put({ key: KEY, stars: 4, comment: '日本語', study: true, updatedAt: '2026-12-31T02:00:00Z' })).status, 200);
	assert.match(calls[0][1], /^https:\/\/api\.github\.com\/repos\/owner\/stacks\/contents\/ratings\/items\/2026\//);

	const got = await (await handleRatings(new Request(`https://x.example/api/ratings?key=${KEY}`), env)).json();
	assert.equal(got.ratings[0].comment, '日本語');
	assert.equal(got.ratings[0].study, true);

	await put({ key: KEY, stars: 1, updatedAt: '2026-12-31T01:00:00Z' }); // 古い採点は捨てる
	assert.match(Buffer.from(file.content, 'base64').toString(), /^stars: { interest: 4 }$/m);
	await put({ key: KEY, stars: { taste: 5 }, changedAt: { taste: '2026-12-31T00:30:00Z' } }); // ほかの軸だけが届く
	const text = Buffer.from(file.content, 'base64').toString();
	assert.match(text, /^stars: { interest: 4, taste: 5 }$/m);
	assert.match(text, /日本語/);
	assert.match(text, /^study: true$/m);

	assert.equal((await put({ key: KEY, stars: 3 }, { origin: 'https://evil.example' })).status, 403);
	assert.equal((await put({ key: '../../x', stars: 3 })).status, 400);
});
