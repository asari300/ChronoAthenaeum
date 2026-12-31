// /api/ratings と /api/study の処理。scripts/serve.mjs と astro dev の両方から使う。
import { readRatings, readStudy, writeRating, writeStudy } from './ratings.mjs';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const hostname = (host = '') => host.replace(/:\d+$/, '').toLowerCase();

/** 別のサイトのページから採点や学習の記録を書き換えられないよう、Host と Origin を確かめる。 */
export function isTrusted(req, extraHosts = []) {
	const host = req.headers.host;
	if (![...LOCAL, ...extraHosts].includes(hostname(host))) return false;
	const origin = req.headers.origin;
	if (!origin) return req.method === 'GET';
	try {
		return new URL(origin).host === host;
	} catch {
		return false;
	}
}

const APIS = {
	'/api/ratings': {
		async read(dir, key) {
			const all = await readRatings(dir);
			return { ratings: key ? all.filter((r) => r.key === key) : all };
		},
		write: async (dir, body) => ({ rating: await writeRating(dir, body) }),
	},
	'/api/study': {
		read: async (dir) => ({ study: await readStudy(dir) }),
		write: async (dir, body) => ({ study: await writeStudy(dir, body?.study) }),
	},
};
export const isApi = (pathname) => Object.hasOwn(APIS, pathname);

export function apiHandler({ stacksDir, extraHosts = [] }) {
	return async (req, res) => {
		const send = (status, body) => {
			res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
			res.end(JSON.stringify(body));
		};
		if (!isTrusted(req, extraHosts)) return send(403, { error: 'このアドレスからは使えません' });
		const url = new URL(req.url, 'http://localhost');
		const api = APIS[url.pathname];
		try {
			if (req.method === 'GET') return send(200, await api.read(stacksDir, url.searchParams.get('key')));
			if (req.method !== 'PUT') return send(405, { error: '使えない操作です' });
			if (!/^application\/json\b/.test(req.headers['content-type'] ?? ''))
				return send(415, { error: 'JSON で送ってください' });
			const chunks = [];
			let size = 0;
			for await (const chunk of req) {
				size += chunk.length;
				if (size > 32768) return send(413, { error: '大きすぎます' });
				chunks.push(chunk);
			}
			return send(200, await api.write(stacksDir, JSON.parse(Buffer.concat(chunks).toString('utf8'))));
		} catch (error) {
			return send(400, { error: error instanceof Error ? error.message : '保存できませんでした' });
		}
	};
}
