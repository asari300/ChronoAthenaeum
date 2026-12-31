// 四択の穴埋め。正解すると次に出る日が延び、間違えるとその場でもう一度出る。記録はこの端末に残す。
type State = { step: number; due: string };
const KEY = 'chrono:study';
/** 正解を重ねたときの間隔（日） */
const STEPS = [1, 3, 7, 16, 35, 90];

const load = (): Record<string, State> => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}');
	} catch {
		return {};
	}
};
const day = (plus = 0) => {
	const d = new Date();
	d.setDate(d.getDate() + plus);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const isDue = (id: string, all = load()) => !all[id] || all[id]!.due <= day();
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
		const all = load();
		const due = this.questions.filter((q) => isDue(this.id_(q), all));
		due.length ? this.start(due) : this.finish('今日の分は終わっています。');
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
		this.show();
	}

	private show() {
		for (const q of this.questions) q.hidden = true;
		const q = this.queue[0];
		if (!q) return this.finish(`${this.total}問中${this.total - this.missed.size}問を一度で正解しました。`);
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
		const all = load();
		// 間違えたものは、この回の最後にもう一度出す。そこで正解しても間隔は最初からにする。
		if (right && !this.missed.has(id)) {
			const step = Math.min((all[id]?.step ?? -1) + 1, STEPS.length - 1);
			all[id] = { step, due: day(STEPS[step]) };
		} else if (right) all[id] = { step: 0, due: day(STEPS[0]) };
		else {
			this.missed.add(id);
			all[id] = { step: -1, due: day() };
		}
		localStorage.setItem(KEY, JSON.stringify(all));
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
