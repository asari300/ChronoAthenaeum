// 単語分析のノートブックが読むデータ。トピックごとの言葉と回数。
import { OPENNESS, countryName, topicCountries } from '../../../lib/origin.mjs';
import { countWords } from '../../../lib/words.mjs';
import { library, ratings, taskOf } from '../../lib/library';

export async function GET() {
	const [lib, saved] = [await library(), await ratings()];
	const stars = new Map(saved.map((r) => [r.key, r.stars]));
	const topics = await Promise.all(
		lib.topics.map(async (t) => ({
			key: t.id,
			title: t.data.title,
			date: t.data.date,
			field: taskOf(t.data.task)?.label ?? t.data.task,
			countries: topicCountries(t.data.sources).map(countryName),
			openness: OPENNESS[t.data.openness ?? 'unknown'],
			stars: stars.get(t.id) ?? 0,
			words: await countWords(`${t.data.title}\n${t.data.summary ?? ''}\n${t.body ?? ''}`),
		})),
	);
	return new Response(JSON.stringify({ topics }), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}
