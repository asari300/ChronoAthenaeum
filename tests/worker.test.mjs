import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { studyFile } from '../lib/study.mjs';
import { pack, packOf } from '../lib/pack.mjs';
import worker, { handleApi, readAsset, refusal } from '../worker/index.ts';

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
	for (const path of ['/', '/2026-12-31/', '/_astro/a.css', '/api/ratings', '/api/study', '/anki/all.txt']) {
		const res = await worker.fetch(new Request(`https://x.example${path}`), { ASSETS: env.ASSETS });
		assert.equal(res.status, 403, path);
		assert.doesNotMatch(await res.text(), /private/);
	}
});

test('まとめた古いページを、同じアドレスで返す', async () => {
	const bytes = (t) => new TextEncoder().encode(t);
	const files = new Map([
		['/2026-12-31/', bytes('new day')],
		['/_pack/day-2026-01-02.bin', pack([['/2026-01-02/', bytes('古い日')], ['/2026-01-02/llm-news/x/', bytes('記事')]])],
		['/_pack/search-ab.bin', pack([['/pagefind/fragment/ja_ab12.pf_fragment', new Uint8Array([31, 139, 0, 255])]])],
	]);
	const ASSETS = { fetch: async (r) => { const f = files.get(new URL(r.url).pathname); return f ? new Response(f) : new Response('ありません', { status: 404 }); } };
	const get = (p, method = 'GET') => readAsset(new Request(`https://x.example${p}`, { method }), { ASSETS });
	assert.equal(await (await get('/2026-12-31/')).text(), 'new day');
	assert.equal(await (await get('/2026-01-02/')).text(), '古い日');
	const page = await get('/2026-01-02/llm-news/x/');
	assert.deepEqual([await page.text(), page.status, page.headers.get('content-type')], ['記事', 200, 'text/html; charset=utf-8']);
	const moved = await get('/2026-01-02/llm-news/x');
	assert.deepEqual([moved.status, moved.headers.get('location')], [307, '/2026-01-02/llm-news/x/']);
	assert.deepEqual([...new Uint8Array(await (await get('/pagefind/fragment/ja_ab12.pf_fragment')).arrayBuffer())], [31, 139, 0, 255]);
	for (const p of ['/2026-01-02/none/', '/2026-01-03/', '/pagefind/fragment/ja_ab99.pf_fragment', '/2026-01-02/__proto__/']) assert.equal((await get(p)).status, 404, p);
	assert.equal(await (await get('/2026-01-02/', 'HEAD')).text(), '');
	assert.equal(packOf('/anki/2026-01-02/a.txt'), undefined);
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
		handleApi(new Request('https://x.example/api/ratings', { method: 'PUT', headers: { origin: 'https://x.example', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), env);
	assert.equal((await put({ key: KEY, stars: 4, comment: '日本語', study: true, updatedAt: '2026-12-31T02:00:00Z' })).status, 200);
	assert.match(calls[0][1], /^https:\/\/api\.github\.com\/repos\/owner\/stacks\/contents\/ratings\/items\/2026\//);

	const got = await (await handleApi(new Request(`https://x.example/api/ratings?key=${KEY}`), env)).json();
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

test('学習の進み具合を GitHub にまとめて書き、カードごとに新しいほうを残す', async () => {
	const files = {};
	const puts = [];
	let conflicts = 1;
	globalThis.fetch = async (url, init = {}) => {
		const path = new URL(url).pathname.split('/contents/')[1];
		if (init.method !== 'PUT') {
			if (path === 'study') return Object.keys(files).length ? Response.json([...Object.keys(files), 'study/memo.txt'].map((p) => ({ path: p }))) : new Response('{}', { status: 404 });
			return files[path] ? Response.json(files[path]) : new Response('{}', { status: 404 });
		}
		const body = JSON.parse(init.body);
		if (conflicts-- > 0) {
			// 読んだあとに、もう1台が先に書いた
			files[path] = { sha: 'other', content: Buffer.from(studyFile({ [KEY]: { b: { step: 2, due: '2027-01-08', at: '2027-01-01T00:00:00.000Z' } } })).toString('base64') };
			return new Response('{}', { status: 409 });
		}
		assert.equal(body.sha, files[path]?.sha);
		puts.push(body.message);
		files[path] = { sha: `s${puts.length}`, content: body.content };
		return Response.json({});
	};
	const card = (step, at, due = '2027-01-03') => ({ step, due, at });
	const put = (study, headers = {}) =>
		handleApi(new Request('https://x.example/api/study', { method: 'PUT', headers: { origin: 'https://x.example', 'content-type': 'application/json', ...headers }, body: JSON.stringify({ study }) }), env);
	const get = async () => (await (await handleApi(new Request('https://x.example/api/study'), env)).json()).study;
	assert.deepEqual(await get(), {});
	const old = { a: card(0, '2026-12-31T01:00:00.000Z'), b: card(0, '2026-12-30T00:00:00.000Z') };
	const res = await put({ [KEY]: old });
	assert.equal(res.status, 200);
	const seen = await get();
	assert.deepEqual([seen[KEY].a.step, seen[KEY].b.step], [0, 2]);
	assert.deepEqual((await res.json()).study, seen); // 送った分の、合わせたあとの値が返る
	assert.deepEqual(puts, ['学習の進み具合を保存']);
	await put({ [KEY]: old }); // 同じものを送り直しても、コミットは増えない
	assert.equal(puts.length, 1);

	assert.equal((await put({ [KEY]: old }, { origin: 'https://evil.example' })).status, 403);
	for (const bad of [{ '../../x': old }, { [KEY]: { 'A/b': old.a } }, { [KEY]: { a: { ...old.a, step: 9 } } }, { [KEY]: { a: { ...old.a, due: 'x' } } }, { [KEY]: { a: { ...old.a, at: 'x' } } }, [], undefined])
		assert.equal((await put(bad)).status, 400);
	assert.equal((await put({ [KEY]: Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`c${i}`, old.a])) })).status, 413);

	// 壊れたファイルは、空とみなして上書きしない
	files['study/2026-q4.json'].content = Buffer.from('{').toString('base64');
	assert.equal((await put({ [KEY]: old })).status, 400);
	assert.equal(puts.length, 1);
});

test('組み立てたあとに変わった採点だけを、分けて返す', async () => {
	const { ratingFile } = await import('../lib/rating-file.mjs');
	const { normalizeRating } = await import('../lib/rating-key.mjs');
	const make = (n) => normalizeRating({ key: `2026-12-31/llm-news/t${n}`, title: 't', stars: { interest: 3 }, changedAt: { interest: '2026-12-31T01:00:00.000Z' } });
	const tree = Array.from({ length: 46 }, (_, n) => ({ type: 'blob', sha: `s${n}`, path: `2026/2026-12-31__llm-news__t${n}.md` }));
	let calls = 0;
	globalThis.fetch = async (url) => {
		calls++;
		if (String(url).includes('/git/trees/')) return Response.json({ tree: [{ type: 'blob', sha: 'x', path: '.gitkeep' }, { type: 'tree', sha: 'y', path: '2026' }, ...tree] });
		const n = Number(/s(\d+)$/.exec(url)[1]);
		return Response.json({ content: Buffer.from(n === 44 ? 'こわれた' : ratingFile(make(n))).toString('base64') });
	};
	const files = { '2026-12-31/llm-news/t0': 's0', '2026-12-31/llm-news/t1': '古い' }; // t0 だけは組み立てたときのまま
	const get = async (from) => (await handleApi(new Request(`https://x.example/api/ratings?from=${from}`), { ...env, ASSETS: { fetch: async () => Response.json({ files }) } })).json();
	const first = await get(0);
	assert.deepEqual([first.ratings.length, first.next, calls], [39, 40, 41]); // こわれた1件だけ抜ける。通信は50まで
	const rest = await get(40);
	assert.deepEqual([rest.ratings.length, rest.next], [5, undefined]);
	assert.ok(![...first.ratings, ...rest.ratings].some((r) => r.key.endsWith('/t0')));
	globalThis.fetch = async () => new Response('', { status: 404 });
	assert.deepEqual(await get(0), { ratings: [] });
});
