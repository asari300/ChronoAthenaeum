import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import worker, { handleRatings, isOwner } from '../worker/index.ts';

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

test('本人だけを通す', async () => {
	assert.equal(await isOwner(withToken(await sign()), env, undefined, jwks), true);
	assert.equal(await isOwner(withToken(), env, undefined, jwks), false);
	assert.equal(await isOwner(withToken('x.y.z'), env, undefined, jwks), false);
	assert.equal(await isOwner(withToken(await sign({ email: 'other@example.com' })), env, undefined, jwks), false);
	assert.equal(await isOwner(withToken(await sign({}, { aud: 'other' })), env, undefined, jwks), false);
	assert.equal(await isOwner(withToken(await sign({}, { iss: 'https://evil.example' })), env, undefined, jwks), false);
	assert.equal(await isOwner(withToken(await sign({}, { exp: Math.floor(Date.now() / 1000) - 600 })), env, undefined, jwks), false);
	const other = await generateKeyPair('RS256');
	assert.equal(await isOwner(withToken(await sign({}, { key: other.privateKey })), env, undefined, jwks), false);
	for (const missing of ['TEAM_DOMAIN', 'POLICY_AUD', 'ALLOWED_EMAIL'])
		assert.equal(await isOwner(withToken(await sign()), { ...env, [missing]: undefined }, undefined, jwks), false);
});

test('Worker に付けた Access の本人情報で通す', async () => {
	const only = { ALLOWED_EMAIL: 'me@example.com', ASSETS: env.ASSETS };
	const as = (email) => ({ access: { aud: 'x', getIdentity: async () => (email ? { email } : undefined) } });
	assert.equal(await isOwner(withToken(), only, as('Me@example.com')), true);
	assert.equal(await isOwner(withToken(), only, as('other@example.com')), false);
	assert.equal(await isOwner(withToken(), only, as(undefined)), false);
	assert.equal(await isOwner(withToken(), only, {}), false);
	assert.equal(await isOwner(withToken(), { ASSETS: env.ASSETS }, as('me@example.com')), false);
	assert.equal(await isOwner(withToken(), only, { access: { getIdentity: async () => { throw new Error('x'); } } }), false);
	assert.equal((await worker.fetch(withToken(), only, as('me@example.com'))).status, 200);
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
	assert.match(Buffer.from(file.content, 'base64').toString(), /^stars: 4$/m);

	assert.equal((await put({ key: KEY, stars: 3 }, { origin: 'https://evil.example' })).status, 403);
	assert.equal((await put({ key: '../../x', stars: 3 })).status, 400);
});
