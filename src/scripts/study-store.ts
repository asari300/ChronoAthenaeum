// 学習の進み具合の保存。答えるたびにこの端末へ残し、区切りでまとめて /api/study へ送る。
// 送るのは、ひと回り終えたとき、ページを離れるとき、次に開いたとき。1問ごとには送らない。
import { STEPS, mergeStudy, newer, normalizeStudy } from '../../lib/study.mjs';

export type State = { step: number; due: string; at: string };
type Cached = State & { pending?: boolean };
type Study = Record<string, Record<string, State>>;

const CACHE = 'chrono:study';
const API = '/api/study';
/** 送り先の上限（32768字）に収める */
const MAX = 30000;

const two = (n: number) => String(n).padStart(2, '0');
export const day = (plus = 0) => {
	const d = new Date();
	d.setDate(d.getDate() + plus);
	return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

/** 答えた時刻の無い前の形は、次に出す日から、答えた日を割り出す。まだ送っていないものとして扱う。 */
function upgrade(c: { step: number; due: string }): Cached {
	const d = new Date(`${c.due}T00:00:00`);
	d.setDate(d.getDate() - (STEPS[c.step] ?? 0));
	return { step: c.step, due: c.due, at: d.toISOString(), pending: true };
}

const split = (id: string) => [id.slice(0, id.indexOf('#')), id.slice(id.indexOf('#') + 1)] as const;
const nest = (id: string, { step, due, at }: Cached): Study => {
	const [key, card] = split(id);
	return { [key]: { [card]: { step, due, at } } };
};

/** この端末の記録。キーは「日付/テーマ/トピック#カードの id」。 */
export function load(): Record<string, Cached> {
	try {
		const out: Record<string, Cached> = {};
		for (const [id, c] of Object.entries(JSON.parse(localStorage.getItem(CACHE) ?? '{}') as Record<string, Cached>)) {
			try {
				const card = c.at ? c : upgrade(c);
				normalizeStudy(nest(id, card)); // 壊れた1件のために、残りを送れなくならないようにする
				out[id] = card;
			} catch {}
		}
		return out;
	} catch {
		return {};
	}
}
const store = (all: Record<string, Cached>) => localStorage.setItem(CACHE, JSON.stringify(all));

export function record(id: string, step: number) {
	const all = load();
	all[id] = { step, due: day(STEPS[step] ?? 0), at: new Date().toISOString(), pending: true };
	store(all);
}

async function call(init?: RequestInit): Promise<Study> {
	const res = await fetch(API, { headers: { accept: 'application/json', ...(init ? { 'content-type': 'application/json' } : {}) }, ...init });
	if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
		const body = (await res.json().catch(() => ({}))) as { error?: string };
		throw new Error(body.error ?? 'ログインが切れた可能性があります。ページを開き直してください');
	}
	return ((await res.json()) as { study: Study }).study;
}

/** ほかの端末の記録を取り込む。 */
async function refresh() {
	const saved = await call();
	const all = load();
	for (const [key, cards] of Object.entries(saved))
		for (const [card, c] of Object.entries(cards)) {
			const id = `${key}#${card}`;
			const old = all[id];
			if (!old || (old.at === c.at && old.step === c.step) || newer(old, c) !== old) all[id] = c;
		}
	store(all);
}

/** まだ送っていない分を送る。leaving は、ページを離れるとき（返事を待てない）。 */
export async function flush(leaving = false) {
	const batches: Record<string, Cached>[] = [];
	let size = Infinity;
	for (const [id, c] of Object.entries(load())) {
		if (!c.pending) continue;
		const add = id.length + 120;
		if (size + add > MAX) [size] = [0, batches.push({})];
		batches.at(-1)![id] = c;
		size += add;
	}
	const send = async (batch: Record<string, Cached>) => {
		const study = Object.entries(batch).reduce<Study>((sum, [id, c]) => mergeStudy(sum, nest(id, c)), {});
		const saved = await call({ method: 'PUT', body: JSON.stringify({ study }), keepalive: leaving });
		const all = load();
		for (const [id, c] of Object.entries(batch)) {
			const [key, card] = split(id);
			// 送っているあいだに答え直していなければ、送り終えたことにする。
			if (all[id]?.at === c.at) all[id] = saved[key]![card]!;
		}
		store(all);
	};
	// keepalive で送れるのは合わせて64KBまでなので、離れるときは最初の1つだけ。残りは次に開いたとき。
	for (const batch of leaving ? batches.slice(0, 1) : batches) await send(batch);
}

let running: Promise<void> | undefined;
/** 取り込んでから、残りを送る。同じページで重ねて呼んでも、1回にまとめる。 */
export const sync = () => (running ??= refresh().finally(() => (running = undefined)).then(() => void flush().catch(() => {})));

addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'hidden') flush(true).catch(() => {});
}, { capture: true });
