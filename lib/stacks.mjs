// WanderersStacks の読み取り。サイトの外（計画・検査・集計）で使う。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { MODEL } from './schema.mjs';

/** このリポジトリの根。ビルド中はこのファイルが別の場所へまとめられるので、目印を上へたどって探す。 */
export const ROOT = (() => {
	let dir = path.dirname(fileURLToPath(import.meta.url));
	while (!fs.existsSync(path.join(dir, 'collect/tasks.yaml'))) {
		const up = path.dirname(dir);
		if (up === dir) throw new Error('collect/tasks.yaml が見つかりません');
		dir = up;
	}
	return dir;
})();
export const STACKS = process.env.WANDERERS_STACKS
	? path.resolve(process.env.WANDERERS_STACKS)
	: path.join(ROOT, 'WanderersStacks');

export function loadTasks() {
	return parse(fs.readFileSync(path.join(ROOT, 'collect/tasks.yaml'), 'utf8')).tasks;
}
export function loadFoundations() {
	return parse(fs.readFileSync(path.join(ROOT, 'collect/foundations.yaml'), 'utf8')).items;
}

/** ファイルの場所からページの ID（= URL）を決める。src/content.config.ts も同じ関数を使う。 */
export function pageId(file) {
	const f = file.replaceAll('\\', '/').replace(/\.md$/, '');
	const day = /^days\/\d{4}\/(.+)$/.exec(f);
	if (day) return day[1].replace(/\/index$/, '');
	const digest = /^digests\/(weekly|monthly)\/(.+)$/.exec(f);
	if (digest) return `${digest[1]}/${digest[2]}`;
	const ratings = /^ratings\/weekly\/(.+)$/.exec(f);
	if (ratings) return `ratings/${ratings[1]}`;
	return undefined;
}

/**
 * 記事の「書いたモデル」に入れる値。利用者が決める。推し量らない。
 * 環境変数 CHRONO_MODEL、WanderersStacks/writer.yaml の model、どちらも無ければ 不明。
 */
export function writerModel(stacks = STACKS) {
	const file = path.join(stacks, 'writer.yaml');
	const value = process.env.CHRONO_MODEL || (fs.existsSync(file) ? parse(fs.readFileSync(file, 'utf8'))?.model : undefined) || '不明';
	const list = [value].flat();
	for (const v of list) if (!MODEL.test(v)) throw new Error(`書いたモデルは Claude/Sonnet5.6 のような形で指定してください: ${v}`);
	return list;
}

/** frontmatter と本文に分ける。 */
export function parsePage(text) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
	try {
		return { data: m ? parse(m[1]) : undefined, body: m?.[2] ?? text };
	} catch (e) {
		return { data: undefined, body: m[2], error: e.message };
	}
}

export function readPages(stacksDir = STACKS) {
	const pages = [];
	for (const top of ['days', 'digests', 'ratings/weekly']) {
		const dir = path.join(stacksDir, top);
		if (!fs.existsSync(dir)) continue;
		for (const rel of fs.readdirSync(dir, { recursive: true })) {
			const file = path.posix.join(top, String(rel).replaceAll('\\', '/'));
			if (!file.endsWith('.md')) continue;
			const text = fs.readFileSync(path.join(stacksDir, file), 'utf8');
			pages.push({ file, id: pageId(file), ...parsePage(text) });
		}
	}
	return pages.sort((a, b) => a.file.localeCompare(b.file));
}
