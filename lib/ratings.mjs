// 採点の読み書き（手元のファイル）と、ほかの端末の採点との合わせ方。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseRating, ratingFile } from './rating-file.mjs';
import { mergeRating, normalizeRating, ratingPath, sameRating } from './rating-key.mjs';

export { normalizeRating, parseRating, ratingFile, ratingPath };

export async function readRatings(stacksDir) {
	const root = path.join(stacksDir, 'ratings/items');
	const files = await fs.readdir(root, { recursive: true }).catch(() => []);
	const out = [];
	for (const file of files.filter((f) => f.endsWith('.md')).sort()) {
		try {
			out.push(parseRating(await fs.readFile(path.join(root, file), 'utf8')));
		} catch (error) {
			throw new Error(`${file}: ${error.message}`);
		}
	}
	return out;
}

export async function writeRating(stacksDir, input) {
	const change = normalizeRating(input);
	const target = path.join(stacksDir, ratingPath(change.key));
	const current = await fs.readFile(target, 'utf8').then(parseRating, () => undefined);
	// 項目ごとに新しいほうを残す。1つの軸だけを送っても、ほかの軸やコメントは消えない。
	const rating = mergeRating(current, change);
	if (current && sameRating(current, rating)) return current;
	await fs.mkdir(path.dirname(target), { recursive: true });
	const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
	await fs.writeFile(temp, ratingFile(rating));
	await fs.rename(temp, target);
	return rating;
}

/**
 * 手元の採点を WanderersStacks の main に合わせて送る。
 * git の差分としては合わせない。採点を読み込み、最新の main に書き直すので、
 * 2台で同じ記事を採点していても衝突せず、項目ごとに新しいほうが残る。
 */
export async function syncRatings(stacksDir, { push = true } = {}) {
	const git = (...args) => execFileSync('git', args, { cwd: stacksDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
	const only = 'ratings/items';
	for (let attempt = 0; attempt < 3; attempt++) {
		git('fetch', '-q', 'origin', 'main');
		const others = [
			...git('diff', '--name-only', 'HEAD', '--', '.', `:!${only}`).split('\n'),
			...git('log', '--format=', '--name-only', 'origin/main..HEAD', '--', '.', `:!${only}`).split('\n'),
		].filter(Boolean);
		if (others.length) throw new Error(`WanderersStacks に、採点以外の送っていない変更があります。先に送るか戻してください:\n${[...new Set(others)].join('\n')}`);

		const mine = await readRatings(stacksDir);
		git('add', '--', only);
		// 手元の分をいったん記録しておく。途中で止まっても git reflog から戻せる。
		if (git('diff', '--cached', '--name-only')) git('commit', '-q', '-m', '採点を保存（合わせる前）');
		git('checkout', '-q', '-B', 'main', 'origin/main');
		for (const rating of mine) await writeRating(stacksDir, rating);
		git('add', '--', only);
		const changed = git('diff', '--cached', '--name-only') !== '';
		if (changed) git('commit', '-q', '-m', '採点を保存');
		try {
			if (changed && push) git('push', '-q', 'origin', 'HEAD:main');
			return changed;
		} catch (error) {
			if (attempt === 2) throw error; // 送る直前にほかの端末が送った。取り直してやり直す
		}
	}
}
