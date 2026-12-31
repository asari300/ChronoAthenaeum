// サイドバーの日付を、「ほかの日」と「採点が終わった日」に分け直す。
// ページは組み立てたときの採点で分かれている。そのあとの採点は、この端末の分はすぐに、ほかの端末の分は届きしだい反映する。
import { labelNear } from '../../lib/dates.mjs';
import { OPEN_DAYS, splitDays } from '../../lib/progress.mjs';
import { current, refreshAll, type Rating } from './rating-store';

type Data = { days: Record<string, string[]>; ratings: Rating[] };
const base = import.meta.env.BASE_URL.replace(/\/$/, '');
const here = location.pathname.replace(/\/?$/, '/');
const lists = (name: string) => [...new Set([...document.querySelectorAll<HTMLElement>(`a[data-days="${name}"]`)].map((a) => a.closest('ul')!))];

function fill(ul: HTMLElement, name: string, dates: string[], empty: string, latest: string) {
	const model = ul.querySelector('li')!;
	const make = (date?: string) => {
		const li = model.cloneNode(true) as HTMLElement;
		const a = li.querySelector('a')!;
		a.dataset.days = name;
		a.querySelector('span')!.textContent = date ? labelNear(date, latest) : empty;
		if (date) a.href = `${base}/${date}/`;
		else a.removeAttribute('href');
		if (date && here === `${base}/${date}/`) a.setAttribute('aria-current', 'page');
		else a.removeAttribute('aria-current');
		return li;
	};
	ul.replaceChildren(...(dates.length ? dates.map((d) => make(d)) : [make()]));
}

async function start() {
	const res = await fetch(`${base}/data/days.json`);
	if (!res.ok) return;
	const data: Data = await res.json();
	const built = new Map(data.ratings.map((r) => [r.key, r]));
	const viewing = document.querySelector<HTMLElement>('[data-viewing]')?.dataset.viewing;
	const latest = Object.keys(data.days).sort().at(-1) ?? '';
	let shown = '';
	const show = () => {
		const { done, open } = splitDays(data.days, (key: string) => current(key, built.get(key)));
		const others = open.filter((d) => d !== viewing).slice(0, OPEN_DAYS);
		const now = JSON.stringify([done, others]);
		if (now === shown) return;
		shown = now;
		for (const ul of lists('open')) fill(ul, 'open', others, 'ありません', latest);
		for (const ul of lists('done')) {
			fill(ul, 'done', done, 'まだありません', latest);
			const count = ul.closest('details')?.querySelector('.cs-done-count');
			if (count) count.textContent = String(done.length);
		}
	};
	show();
	addEventListener('chrono:rated', show);
	const keys = await refreshAll();
	for (const key of keys) dispatchEvent(new CustomEvent('chrono:rated', { detail: key }));
}
start().catch(() => {}); // 読めなければ、組み立てたときの並びのまま使う
