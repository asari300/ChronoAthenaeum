// 採点の保存。まずこの端末に残し、そのあと /api/ratings へ送る。
// 送り先は、手元では scripts/serve.mjs、Cloudflare では worker/index.ts。どちらも WanderersStacks のファイルに書く。
// 合わせ方は端末側も送り先も同じ（lib/rating-key.mjs の mergeRating）。項目ごとに新しいほうを残す。
import { mergeRating, normalizeRating } from '../../lib/rating-key.mjs';
import type { Rating } from '../lib/library';

export type { Rating };
type Cached = Rating & { pending?: boolean };
/** 変えた項目だけを渡す。 */
export type Change = { key: string; title: string; impact?: number; stars?: Record<string, number>; comment?: string; study?: boolean };

const CACHE = 'chrono:ratings';
const CHECKED = 'chrono:ratings:checked';
const API = '/api/ratings';

function load(): Record<string, Cached> {
	try {
		const all: Record<string, Cached> = JSON.parse(localStorage.getItem(CACHE) ?? '{}');
		// 前の形で残っているものは、読むときに今の形にする。
		for (const [key, r] of Object.entries(all))
			if (!r.changedAt) all[key] = { ...(normalizeRating(r) as Rating), ...(r.pending ? { pending: true } : {}) };
		return all;
	} catch {
		return {};
	}
}
const store = (all: Record<string, Cached>) => localStorage.setItem(CACHE, JSON.stringify(all));
const plain = ({ pending, ...rating }: Cached): Rating => rating;

function put(rating: Rating, pending: boolean) {
	const all = load();
	const old = all[rating.key];
	const merged = mergeRating(old && plain(old), rating) as Rating;
	all[rating.key] = pending || old?.pending ? { ...merged, pending: true } : merged;
	store(all);
	return merged;
}

/** ページに埋め込まれた採点と、この端末の採点を合わせたもの。 */
export function current(key: string, built?: Rating): Rating | undefined {
	const cached = load()[key];
	return mergeRating(built, cached && plain(cached)) as Rating | undefined;
}

/** ほかの端末で付けた採点を取り込む。 */
export async function refresh(key: string) {
	const res = await fetch(`${API}?key=${encodeURIComponent(key)}`, { headers: { accept: 'application/json' } });
	if (!res.ok || !res.headers.get('content-type')?.includes('json')) return;
	for (const r of ((await res.json()) as { ratings: Rating[] }).ratings) put(r, false);
}

/**
 * サイトを組み立てたあとに変わった採点を、まとめて取り込む。変わった項目のキーを返す。
 * ページを開くたびに聞かないよう、1分に1回までにする。
 */
export async function refreshAll(): Promise<string[]> {
	const last = Number(localStorage.getItem(CHECKED));
	if (last <= Date.now() && Date.now() - last < 60_000) return [];
	localStorage.setItem(CHECKED, String(Date.now()));
	const keys: string[] = [];
	for (let from = 0, n = 0; n < 5; n++) {
		const res = await fetch(`${API}?from=${from}`, { headers: { accept: 'application/json' } });
		if (!res.ok || !res.headers.get('content-type')?.includes('json')) break;
		const { ratings, next } = (await res.json()) as { ratings: Rating[]; next?: number };
		for (const r of ratings) {
			const before = JSON.stringify(load()[r.key]);
			put(r, false);
			if (JSON.stringify(load()[r.key]) !== before) keys.push(r.key);
		}
		if (!next) break;
		from = next;
	}
	return keys;
}

export async function save({ key, title, impact, ...change }: Change) {
	const now = new Date().toISOString();
	const fields = [...Object.keys(change.stars ?? {}), ...Object.keys(change).filter((f) => f !== 'stars')];
	const record = normalizeRating({ key, title, impact, ...change, changedAt: Object.fromEntries(fields.map((f) => [f, now])) });
	put(record as Rating, true);
	await enqueue(key);
}

/** 続けて押しても順番どおりに送る。 */
let queue: Promise<unknown> = Promise.resolve();
function enqueue(key: string) {
	const run = queue.then(async () => {
		const mine = load()[key];
		if (!mine?.pending) return; // 先に送った分に含まれていた
		const sent = plain(mine);
		const res = await fetch(API, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) });
		if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
			const body = (await res.json().catch(() => ({}))) as { error?: string };
			throw new Error(body.error ?? 'ログインが切れた可能性があります。ページを開き直してください');
		}
		const { rating } = (await res.json()) as { rating: Rating };
		const all = load();
		// 送っているあいだに変えていなければ、送り終えたことにする。
		if (all[key]?.updatedAt === sent.updatedAt) delete all[key]!.pending;
		store(all);
		put(rating, false);
	});
	queue = run.catch(() => {});
	return run;
}

/** 送れていない採点をまとめて送る。 */
export async function flush() {
	for (const { key, pending } of Object.values(load())) if (pending) await enqueue(key);
}
