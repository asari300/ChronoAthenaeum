// 作ったサイト（dist）を手元で見るためのサーバー。採点と学習の進み具合は WanderersStacks のファイルに保存する。
//   npm run serve            http://localhost:4327/
//   CHRONO_PORT / CHRONO_HOST で待ち受け先、CHRONO_ALLOWED_HOSTS で許す名前（カンマ区切り）を変えられる。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { packOf, packPath, packType, unpack } from '../lib/pack.mjs';
import { byteRange } from '../lib/range.mjs';
import { apiHandler, isApi } from '../lib/ratings-api.mjs';
import { ROOT, STACKS } from '../lib/stacks.mjs';

const TYPES = {
	'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
	'.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
	'.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
};

export function createServer({ dist = path.join(ROOT, 'dist'), stacksDir = STACKS, extraHosts = [] } = {}) {
	const api = apiHandler({ stacksDir, extraHosts });
	return http.createServer((req, res) => {
		let pathname;
		try {
			pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
		} catch {
			res.writeHead(400).end();
			return;
		}
		if (isApi(pathname)) return void api(req, res);
		if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end();
		const target = path.join(dist, path.normalize(pathname));
		if (target !== dist && !target.startsWith(dist + path.sep)) return void res.writeHead(403).end();
		const name = packOf(pathname);
		const packed = name && path.join(dist, packPath(name));
		if (packed && fs.existsSync(packed)) {
			const all = fs.readFileSync(packed);
			const body = unpack(all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength), pathname);
			if (body) return void res.writeHead(200, { 'content-type': packType(name), 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }).end(req.method === 'HEAD' ? undefined : body);
		}
		const isDir = fs.statSync(target, { throwIfNoEntry: false })?.isDirectory();
		if (isDir && !pathname.endsWith('/')) return void res.writeHead(301, { location: `${encodeURI(pathname)}/` }).end();
		const file = isDir ? path.join(target, 'index.html') : target;
		const found = fs.statSync(file, { throwIfNoEntry: false })?.isFile();
		const send = found ? file : path.join(dist, '404.html');
		if (!fs.existsSync(send)) return void res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('先に npm run build を実行してください');
		const { size } = fs.statSync(send);
		const range = found && send.endsWith('.mp4') ? byteRange(req.headers.range, size) : undefined;
		if (range === null) return void res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
		res.writeHead(range ? 206 : found ? 200 : 404, {
			...(send.endsWith('.mp4') ? { 'accept-ranges': 'bytes' } : {}),
			...(range ? { 'content-range': `bytes ${range.start}-${range.end}/${size}`, 'content-length': range.end - range.start + 1 } : {}),
			'content-type': TYPES[path.extname(send)] ?? 'application/octet-stream',
			'cache-control': pathname.startsWith('/_astro/') ? 'max-age=31536000, immutable' : 'no-cache',
			'x-content-type-options': 'nosniff',
		});
		if (req.method === 'HEAD') return void res.end();
		fs.createReadStream(send, range).on('error', () => res.destroy()).pipe(res);
	});
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const port = Number(process.env.CHRONO_PORT ?? 4327);
	const host = process.env.CHRONO_HOST ?? '127.0.0.1';
	const extraHosts = (process.env.CHRONO_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
	createServer({ extraHosts }).listen(port, host, () => console.log(`黄昏蒐集館: http://localhost:${port}/`));
}
