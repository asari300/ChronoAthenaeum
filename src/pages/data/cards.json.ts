// 復習のページが読む、全カードの一覧。どれが今日の分かは、端末の記録と合わせて決める。
import { decks, ratings, slim } from '../../lib/library';

export async function GET() {
	const saved = new Map((await ratings()).map((r) => [r.key, r]));
	const list = decks().map((d) => ({ key: d.key, task: d.group ? d.key.split('/')[1] : 'topics', saved: slim(saved.get(d.key)), cards: d.cards.map((c) => [c.id, c.rank ?? 0]) }));
	return new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}
