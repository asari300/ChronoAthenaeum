// 採点の保存。まずこの端末に残し、そのあと /api/ratings へ送る。
// 送り先は、手元では scripts/serve.mjs、Cloudflare では worker/index.ts。どちらも WanderersStacks のファイルに書く。
export type Rating = {
	key: string;
	title: string;
	impact?: number;
	stars: number;
	comment: string;
	study?: boolean;
	updatedAt: string;
};
type Cached = Rating & { pending?: boolean };

const CACHE = 'chrono:ratings';
const API = '/api/ratings';

const load = (): Record<string, Cached> => {
	try {
		return JSON.parse(localStorage.getItem(CACHE) ?? '{}');
	} catch {
		return {};
	}
};
const store = (all: Record<string, Cached>) => localStorage.setItem(CACHE, JSON.stringify(all));

/** ページに埋め込まれた採点と、この端末の採点の、新しいほう。 */
export function current(key: string, built?: Rating): Rating | undefined {
	const cached = load()[key];
	if (!cached) return built;
	return built && built.updatedAt > cached.updatedAt ? built : cached;
}

/** ほかの端末で付けた採点を取り込む。 */
export async function refresh(key: string) {
	const res = await fetch(`${API}?key=${encodeURIComponent(key)}`, { headers: { accept: 'application/json' } });
	if (!res.ok || !res.headers.get('content-type')?.includes('json')) return;
	const { ratings } = (await res.json()) as { ratings: Rating[] };
	const all = load();
	for (const r of ratings) if (!all[r.key] || all[r.key]!.updatedAt < r.updatedAt) all[r.key] = r;
	store(all);
}

export async function save(rating: Omit<Rating, 'updatedAt'>) {
	const record: Rating = { ...rating, updatedAt: new Date().toISOString() };
	store({ ...load(), [record.key]: { ...record, pending: true } });
	await enqueue(record);
}

/** 続けて押しても順番どおりに送る。 */
let queue: Promise<unknown> = Promise.resolve();
function enqueue(record: Rating) {
	const run = queue.then(async () => {
		// 待っているあいだに新しい採点が入ったら、古いほうは送らない。
		const latest = load()[record.key];
		if (latest && latest.updatedAt > record.updatedAt) return;
		const res = await fetch(API, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(record) });
		if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
			const body = (await res.json().catch(() => ({}))) as { error?: string };
			throw new Error(body.error ?? 'ログインが切れた可能性があります。ページを開き直してください');
		}
		const all = load();
		if (all[record.key]?.updatedAt === record.updatedAt) {
			delete all[record.key]!.pending;
			store(all);
		}
	});
	queue = run.catch(() => {});
	return run;
}

/** 送れていない採点をまとめて送る。 */
export async function flush() {
	for (const { pending, ...record } of Object.values(load())) if (pending) await enqueue(record);
}
