// Anki の読み込み用データ。/anki/all.txt、/anki/<言語>.txt、/anki/<日付>/<タスク>/<トピック>.txt
// 語学は、サイトを組み立てたときの理解度に合わせて、出す段階までのカードを入れる。
import { ankiText } from '../../../lib/cards.mjs';
import { reviewLevel } from '../../../lib/rating-key.mjs';
import { decks, ratings } from '../../lib/library';

export async function getStaticPaths() {
	const saved = new Map((await ratings()).map((r) => [r.key, r]));
	const list = decks().map((d) => (d.group ? { ...d, cards: d.cards.filter((c) => c.rank! <= reviewLevel(saved.get(d.key))) } : d));
	const languages = Map.groupBy(list.filter((d) => d.group), (d) => d.key.split('/')[1]!);
	return [
		{ params: { file: 'all' }, props: { list } },
		...[...languages].map(([file, own]) => ({ params: { file }, props: { list: own } })),
		...list.map((deck) => ({ params: { file: deck.key }, props: { list: [deck] } })),
	];
}

export const GET = ({ props }: { props: { list: ReturnType<typeof decks> } }) =>
	new Response(ankiText(props.list), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
