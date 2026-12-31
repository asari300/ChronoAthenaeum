// Anki の読み込み用データ。/anki/all.txt と /anki/<日付>/<タスク>/<トピック>.txt
import { ankiText } from '../../../lib/cards.mjs';
import { decks } from '../../lib/library';

export function getStaticPaths() {
	const list = decks();
	return [
		{ params: { file: 'all' }, props: { list } },
		...list.map((deck) => ({ params: { file: deck.key }, props: { list: [deck] } })),
	];
}

export const GET = ({ props }: { props: { list: ReturnType<typeof decks> } }) =>
	new Response(ankiText(props.list), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
