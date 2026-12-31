// 単語分析のノートブックが読むデータ。トピックごとの言葉と回数。
import { OPENNESS, countryName, topicCountries } from '../../../lib/origin.mjs';
import { AXES, starsOf } from '../../../lib/rating-key.mjs';
import { countWords } from '../../../lib/words.mjs';
import { library, ratings, taskOf } from '../../lib/library';

export async function GET() {
	const [lib, saved] = [await library(), await ratings()];
	const byKey = new Map(saved.map((r) => [r.key, r]));
	const topics = await Promise.all(
		lib.topics.map(async (t) => ({
			key: t.id,
			title: t.data.title,
			date: t.data.date,
			field: taskOf(t.data.task)?.label ?? t.data.task,
			countries: topicCountries(t.data.sources).map(countryName),
			lookback: !!t.data.lookback,
			openness: OPENNESS[t.data.openness ?? 'unknown'],
			stars: Object.fromEntries(AXES.map((x) => [x.id, starsOf(byKey.get(t.id), x.id)])),
			words: await countWords(`${t.data.title}\n${t.data.summary ?? ''}\n${t.body ?? ''}`),
		})),
	);
	return new Response(JSON.stringify({ axes: AXES, topics }), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}
