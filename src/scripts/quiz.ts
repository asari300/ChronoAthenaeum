// 四択の穴埋め。正解すると次に出る日が延び、間違えるとその場でもう一度出る。
// 進み具合の保存と、ほかの端末との合わせ方は study-store.ts。
import { reviewLevel } from '../../lib/rating-key.mjs';
import { STEPS } from '../../lib/study.mjs';
import { current, type Rating } from './rating-store';
import { day, flush, load, record, sync } from './study-store';

const isDue = (id: string, all = load()) => !all[id] || all[id]!.due <= day();
/** 保存先の返事を待つ長さ。届かなければ、この端末の記録で始める。 */
const WAIT = 5000;
const synced = () => Promise.race([sync(), new Promise((r) => setTimeout(r, WAIT))]).catch(() => {});
const shuffle = <T>(list: T[]) => {
	for (let i = list.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[list[i], list[j]] = [list[j]!, list[i]!];
	}
	return list;
};

const rankOf = (q: HTMLElement) => Number(q.dataset.rank ?? 0);

class CsQuiz extends HTMLElement {
	private queue: HTMLElement[] = [];
	private total = 0;
	private missed = new Set<string>();

	connectedCallback() {
		this.wire([...this.querySelectorAll<HTMLElement>('.cs-q')]); // 理解度を変えると増えるので、隠れている問題も含める
		this.button.addEventListener('click', () => this.again());
		void this.open();
	}

	protected wire(list: HTMLElement[]) {
		for (const q of list) {
			for (const b of q.querySelectorAll<HTMLButtonElement>('.cs-choices button')) b.addEventListener('click', () => this.answer(q, b));
			q.querySelector('.cs-next')!.addEventListener('click', () => this.next());
		}
	}

	protected async open() {
		this.count('学習の記録を読み込んでいます');
		await synced();
		const due = this.due();
		due.length ? this.start(due) : this.finish('今日の分は終わっています。');
		// 開いたままの画面に戻ったとき、終わっていて、新しい分があれば始める。
		document.addEventListener('visibilitychange', async () => {
			if (!this.idle) return;
			await synced();
			const due = this.due();
			if (this.idle && due.length) this.start(due);
		});
		// 理解度の☆を減らして問題が増えたら、続きを出せるようにする。
		addEventListener('chrono:rated', () => this.idle && this.offer());
	}

	protected again(): void | Promise<void> {
		const due = this.due();
		this.start(due.length ? due : this.questions);
	}

	/** ボタンの文を、いま出せるものに合わせる。 */
	protected offer() {
		const n = this.due().length;
		this.button.textContent = n ? `あと${n}問を解く` : '全問をもう一度';
	}

	protected get idle() {
		return document.visibilityState === 'visible' && !this.querySelector<HTMLElement>('.cs-done')!.hidden;
	}
	protected get button() {
		return this.querySelector<HTMLButtonElement>('.cs-again')!;
	}
	protected count(text: string) {
		this.querySelector('.cs-count')!.textContent = text;
	}

	protected due() {
		const all = load();
		return this.questions.filter((q) => isDue(this.id_(q), all));
	}

	/** 語学では、理解度の☆に合った段階までの問題だけ。 */
	protected get questions() {
		const { key, lesson } = this.dataset;
		const all = [...this.querySelectorAll<HTMLElement>('.cs-q')];
		if (lesson === undefined) return all;
		const level = reviewLevel(current(key!, lesson ? (JSON.parse(lesson) as Rating) : undefined));
		return all.filter((q) => rankOf(q) <= level);
	}
	protected id_ = (q: HTMLElement) => `${q.dataset.key ?? this.dataset.key}#${q.dataset.id}`;

	protected start(list: HTMLElement[]) {
		this.missed.clear();
		this.total = list.length;
		// 基礎の問題は、書かれた順に先に出す。そのあとの問題は、毎回並びを変える。語学では、単語の意味（1）を先にする。
		const basic = (q: HTMLElement) => q.dataset.level === 'basic';
		const words = (q: HTMLElement) => Number(rankOf(q) !== 1);
		this.queue = [...list.filter(basic), ...shuffle(list.filter((q) => !basic(q))).sort((a, b) => words(a) - words(b))];
		this.querySelector<HTMLElement>('.cs-done')!.hidden = true;
		this.querySelector('.cs-saved')!.textContent = '';
		this.show();
	}

	private show() {
		for (const q of this.querySelectorAll<HTMLElement>('.cs-q')) q.hidden = true;
		const q = this.queue[0];
		if (!q) {
			this.finish(`${this.total}問中${this.total - this.missed.size}問を一度で正解しました。`);
			return void this.send();
		}
		const box = q.querySelector('.cs-choices')!;
		const buttons = shuffle([...box.querySelectorAll<HTMLButtonElement>('button')]);
		for (const b of buttons) {
			b.disabled = false;
			b.classList.remove('right', 'wrong');
			box.append(b);
		}
		q.querySelector<HTMLElement>('.cs-answer')!.hidden = true;
		q.hidden = false;
		this.count(`残り ${this.queue.length}問`);
	}

	private answer(q: HTMLElement, chosen: HTMLButtonElement) {
		const right = chosen.hasAttribute('data-correct');
		for (const b of q.querySelectorAll<HTMLButtonElement>('.cs-choices button')) {
			b.disabled = true;
			if (b.hasAttribute('data-correct')) b.classList.add('right');
		}
		if (!right) chosen.classList.add('wrong');

		const id = this.id_(q);
		// 間違えたものは、この回の最後にもう一度出す。そこで正解しても間隔は最初からにする。
		if (!right) this.missed.add(id);
		// まだ出す日でないカードを解き直して正解しても、間隔は延ばさない。
		if (!right || isDue(id)) record(id, !right ? -1 : this.missed.has(id) ? 0 : Math.min((load()[id]?.step ?? -1) + 1, STEPS.length - 1));
		if (!right) this.queue.push(q);

		const box = q.querySelector<HTMLElement>('.cs-answer')!;
		box.querySelector('.cs-verdict')!.textContent = right ? '正解' : '不正解。この回の最後にもう一度出します。';
		box.hidden = false;
		box.focus({ preventScroll: true });
		box.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
	}

	private next() {
		this.queue.shift();
		this.show();
	}

	/** ひと回りの分をまとめて保存する。 */
	private async send() {
		const status = this.querySelector('.cs-saved')!;
		status.textContent = '保存しています';
		try {
			await flush();
			status.textContent = '進み具合を保存しました';
		} catch (error) {
			status.textContent = `この端末に残しました。次に開いたとき送り直します（${(error as Error).message}）`;
		}
	}

	protected finish(text: string) {
		const all = load();
		const dates = this.questions.map((q) => all[this.id_(q)]?.due).filter((d): d is string => !!d).sort();
		const done = this.querySelector<HTMLElement>('.cs-done')!;
		done.querySelector('p')!.textContent = dates[0] && dates[0] > day() ? `${text}次に出るのは ${dates[0]} です。` : text;
		done.hidden = false;
		this.count('');
		this.offer();
	}
}

type Entry = { key: string; task: string; saved?: Rating; cards: [string, number][] };
/** 1回にまとめて出す数 */
const SET = 20;

/** 前に解いたカードのうち、今日の分を、課をまたいで出す。問題の文は、それぞれの学習ページから取り寄せる。 */
class CsReview extends CsQuiz {
	private list: Entry[] = [];
	private only = '';

	protected async open() {
		this.count('学習の記録を読み込んでいます');
		const get = async () => {
			const res = await fetch('/data/cards.json');
			if (!res.ok || !res.headers.get('content-type')?.includes('json')) throw new Error('カードの一覧を読めませんでした。ページを開き直してください');
			this.list = await res.json();
		};
		try {
			await Promise.all([get(), synced()]);
		} catch (error) {
			return this.count((error as Error).message);
		}
		for (const b of this.picks)
			b.addEventListener('click', () => {
				this.only = b.dataset.only!;
				void this.again();
			});
		await this.again();
	}

	private get picks() {
		return [...this.querySelectorAll<HTMLButtonElement>('.cs-pick button')];
	}

	/** 今日の分。出す日の早いものから。 */
	private waiting(only = this.only) {
		const all = load();
		const today = day();
		return this.list
			.filter((d) => !only || d.task === only)
			.flatMap((d) => {
				const level = d.task === 'topics' ? Infinity : reviewLevel(current(d.key, d.saved));
				return d.cards.filter(([, rank]) => rank <= level).map(([id]) => ({ key: d.key, id, due: all[`${d.key}#${id}`]?.due }));
			})
			.filter((c) => c.due && c.due <= today)
			.sort((a, b) => a.due!.localeCompare(b.due!));
	}

	protected async again() {
		for (const b of this.picks) {
			b.setAttribute('aria-pressed', String(b.dataset.only === this.only));
			const n = this.waiting(b.dataset.only!).length;
			b.querySelector('b')!.textContent = String(n);
			b.disabled = !n && b.dataset.only !== '';
		}
		const set = this.waiting().slice(0, SET);
		this.querySelector<HTMLElement>('.cs-done')!.hidden = true;
		const box = this.querySelector('.cs-questions')!;
		box.replaceChildren();
		if (!set.length) return this.finish('今日の復習はありません。');
		this.count('問題を読み込んでいます');
		const run = (this.run = {}); // 読み込みの途中で範囲を変えたら、前の分は捨てる
		try {
			const keys = [...new Set(set.map((c) => c.key))];
			const pages = await Promise.all(keys.map(async (key) => {
				const res = await fetch(`/study/${key}/`);
				if (!res.ok) throw new Error('問題を読めませんでした。ページを開き直してください');
				return [key, new DOMParser().parseFromString(await res.text(), 'text/html')] as const;
			}));
			if (this.run !== run) return;
			const docs = new Map(pages);
			for (const { key, id } of set) {
				const q = docs.get(key)!.querySelector<HTMLElement>(`.cs-q[data-id="${id}"]`);
				if (!q) continue;
				q.dataset.key = key;
				box.append(q);
			}
		} catch (error) {
			return this.count((error as Error).message);
		}
		this.wire(this.questions);
		this.start(this.questions);
	}
	private run = {};

	protected offer() {
		const n = this.waiting().length;
		this.button.hidden = !n;
		this.button.textContent = `次の${Math.min(n, SET)}問（残り${n}問）`;
	}
}

class CsDue extends HTMLElement {
	connectedCallback() {
		this.show();
		const update = () => sync().then(() => this.show(), () => {});
		void update();
		// 「戻る」で前の画面のまま表示されたとき
		addEventListener('pageshow', (e) => e.persisted && (this.show(), void update()));
	}

	private show() {
		const ids: string[] = JSON.parse(this.dataset.ids ?? '[]');
		const all = load();
		const n = ids.filter((id) => isDue(`${this.dataset.key}#${id}`, all)).length;
		this.textContent = n ? `今日 ${n}問` : '今日の分は終わり';
	}
}

if (!customElements.get('cs-quiz')) {
	customElements.define('cs-quiz', CsQuiz);
	customElements.define('cs-review', CsReview);
	customElements.define('cs-due', CsDue);
}
