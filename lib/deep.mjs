// 深掘り（marimo のスライドと manim の動画）の置き場所と読み込み。
//   WanderersStacks/deep/<年>/<日付>__<テーマ>__<トピック>/
//     deep.yaml    題、書いたモデル、読む分数
//     slides.py    スライドの元（layouts/slides.slides.json で1セル1枚にする）
//     scenes.py    動画の元
//     index.html、*.mp4   書き出したもの。サイトはこれをそのまま配る
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import { parse } from 'yaml';
import { KEY } from './rating-key.mjs';
import { MODEL } from './schema.mjs';

/** Cloudflare は1ファイル 25MiB まで。余裕を見る。 */
export const MAX_FILE = 20 * 1024 * 1024;
const meta = z.object({
	title: z.string().min(1),
	model: z.array(z.string().regex(MODEL)).min(1),
	minutes: z.number().int().min(1).max(20),
}).strict();

export const deepDir = (stacks, key) => {
	if (!KEY.test(key)) throw new Error('対象は 日付/テーマ/トピック の形で指定してください');
	return path.join(stacks, 'deep', key.slice(0, 4), key.replaceAll('/', '__'));
};

export function readDeep(stacks) {
	const root = path.join(stacks, 'deep');
	if (!fs.existsSync(root)) return [];
	return fs.readdirSync(root).sort().flatMap((year) => fs.readdirSync(path.join(root, year)).sort().map((name) => {
		const dir = path.join(root, year, name);
		const key = name.replaceAll('__', '/');
		try {
			if (deepDir(stacks, key) !== dir) throw new Error('フォルダの名前が正しくありません');
			const data = meta.parse(parse(fs.readFileSync(path.join(dir, 'deep.yaml'), 'utf8')));
			const files = fs.readdirSync(dir).filter((f) => f === 'index.html' || /^[A-Za-z0-9_-]+\.mp4$/.test(f));
			if (!files.includes('index.html')) throw new Error('index.html がありません。npm run deep で書き出してください');
			for (const f of files) if (fs.statSync(path.join(dir, f)).size > MAX_FILE) throw new Error(`${f} が大きすぎます（20MiB まで）`);
			return { key, dir, files, ...data };
		} catch (error) {
			return { key, dir, files: [], error: error.message };
		}
	}));
}
