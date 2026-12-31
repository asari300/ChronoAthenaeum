// 採点の読み書き（手元のファイル）。
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeRating, ratingFile, ratingPath } from './rating-key.mjs';

export { normalizeRating, ratingPath };

export async function readRatings(stacksDir) {
	const root = path.join(stacksDir, 'ratings/items');
	const files = await fs.readdir(root, { recursive: true }).catch(() => []);
	const out = [];
	for (const file of files.filter((f) => f.endsWith('.json')).sort()) {
		const raw = JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
		out.push(normalizeRating(raw));
	}
	return out;
}

export async function writeRating(stacksDir, input) {
	const rating = normalizeRating(input);
	const target = path.join(stacksDir, ratingPath(rating.key));
	const current = await fs.readFile(target, 'utf8').then(JSON.parse, () => undefined);
	// 古い端末の未送信分が、新しい採点を上書きしないようにする。
	if (current && current.updatedAt > rating.updatedAt) return current;
	await fs.mkdir(path.dirname(target), { recursive: true });
	const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
	await fs.writeFile(temp, ratingFile(rating));
	await fs.rename(temp, target);
	return rating;
}
