// サイドバーで、採点が終わった日を分けるためのデータ。日ごとのトピックと、組み立てたときの採点（コメントは入れない）。
// files は、組み立てたときの採点ファイルの目印。Worker は、これと違うファイルだけを GitHub から読む。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ratingPath } from '../../../lib/rating-key.mjs';
import { STACKS } from '../../../lib/stacks.mjs';
import { dayTopics, ratings, slim } from '../../lib/library';

/** Git が付ける目印と同じもの。WanderersStacks は SHA-256 のリポジトリ */
const blobId = (body: Buffer) => createHash('sha256').update(`blob ${body.length}\0`).update(body).digest('hex');

export async function GET() {
	const saved = await ratings();
	return new Response(
		JSON.stringify({
			days: await dayTopics(),
			ratings: saved.map(slim),
			files: Object.fromEntries(saved.map((r) => [r.key, blobId(fs.readFileSync(path.join(STACKS, ratingPath(r.key))))])),
		}),
		{ headers: { 'content-type': 'application/json; charset=utf-8' } },
	);
}
