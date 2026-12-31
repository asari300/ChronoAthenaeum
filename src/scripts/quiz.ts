// 四択の穴埋め。正解すると次に出る日が延び、間違えるとその場でもう一度出る。
// 進み具合の保存と、ほかの端末との合わせ方は study-store.ts。
import { STEPS } from '../../lib/study.mjs';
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

class CsQuiz extends HTMLElement {
	private queue: HTMLElement[] = [];
	private total = 0;
	private missed = new Set<string>();

	connectedCallback() {
		for (const q of this.questions) {
			for (const b of q.querySelectorAll<HTMLButtonElement>('.cs-choices button')) b.addEventListener('click', () => this.answer(q, b));
			q.querySelector('.cs-next')!.addEventListener('click', () => this.next());
		}
		this.querySelector('.cs-again')!.addEventListener('click', () => this.start(this.questions));
		void this.open();
	}

	private async open() {
		this.querySelector('.cs-count')!.textContent = '学習の記録を読み込んでいます';
		await synced();
		const due = this.due();
		due.length ? this.start(due) : this.finish('今日の分は終わっています。');
		// 開いたままの画面に戻ったとき、終わっていて、新しい分があれば始める。
		document.addEventListener('visibilitychange', async () => {
			const idle = () => document.visibilityState === 'visible' && !this.querySelector<HTMLElement>('.cs-done')!.hidden;
			if (!idle()) return;
			await synced();
			const due = this.due();
			if (idle() && due.length) this.start(due);
		});
	}

	private due() {
		const all = load();
		return this.questions.filter((q) => isDue(this.id_(q), all));
	}

	private get questions() {
		return [...this.querySelectorAll<HTMLElement>('.cs-q')];
	}
	private id_ = (q: HTMLElement) => `${this.dataset.key}#${q.dataset.id}`;

	private start(list: HTMLElement[]) {
		this.missed.clear();
		this.total = list.length;
		// 基礎の問題は、書かれた順に先に出す。そのあとの問題は、毎回並びを変える。
		const basic = (q: HTMLElement) => q.dataset.level === 'basic';
		this.queue = [...list.filter(basic), ...shuffle(list.filter((q) => !basic(q)))];
		this.querySelector<HTMLElement>('.cs-done')!.hidden = true;
		this.querySelector('.cs-saved')!.textContent = '';
		this.show();
	}

	private show() {
		for (const q of this.questions) q.hidden = true;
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
		this.querySelector('.cs-count')!.textContent = `残り ${this.queue.length}問`;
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

	private finish(text: string) {
		const all = load();
		const dates = this.questions.map((q) => all[this.id_(q)]?.due).filter((d): d is string => !!d).sort();
		const done = this.querySelector<HTMLElement>('.cs-done')!;
		done.querySelector('p')!.textContent = dates[0] && dates[0] > day() ? `${text}次に出るのは ${dates[0]} です。` : text;
		done.hidden = false;
		this.querySelector('.cs-count')!.textContent = '';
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
	customElements.define('cs-due', CsDue);
}
