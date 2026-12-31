import { starsOf } from '../../lib/rating-key.mjs';
import { current, flush, refresh, save, type Change, type Rating } from './rating-store';

const parse = (json?: string): Rating | undefined => (json ? JSON.parse(json) : undefined);

class CsRating extends HTMLElement {
	private rating?: Rating;
	private timer?: number;

	connectedCallback() {
		const { key, title = '', impact } = this.dataset;
		if (!key) return;
		this.read();
		// 1つのトピックを開いているときだけ、最新を取りに行く（一覧では件数分の通信になるため）。
		if (this.dataset.live !== undefined) refresh(key).then(() => dispatchEvent(new CustomEvent('chrono:rated', { detail: key })), () => {});
		addEventListener('chrono:rated', (e) => {
			if ((e as CustomEvent).detail === key) this.read();
		});

		const submit = async (change: Partial<Change>) => {
			this.status('保存中…');
			const sent = save({ key, title, impact: Number(impact) || undefined, ...change });
			dispatchEvent(new CustomEvent('chrono:rated', { detail: key }));
			try {
				await sent;
				this.status('保存しました');
				dispatchEvent(new CustomEvent('chrono:rated', { detail: key })); // ほかの端末の分も届いている
			} catch (error) {
				this.status(`この端末に残しました。次に開いたとき送り直します（${(error as Error).message}）`, true);
			}
		};

		for (const group of this.querySelectorAll<HTMLElement>('.cs-stars')) {
			const axis = group.dataset.axis!;
			for (const button of group.querySelectorAll('button')) {
				button.addEventListener('click', () => {
					const value = Number(button.value);
					submit({ stars: { [axis]: value === starsOf(this.rating, axis) ? 0 : value } }); // 同じ☆をもう一度押すと取り消す
				});
			}
		}
		this.querySelector('.cs-study')?.addEventListener('click', () => submit({ study: !this.rating?.study }));
		this.querySelector('form')?.addEventListener('submit', (e) => {
			e.preventDefault();
			const area = this.querySelector('textarea')!;
			area.defaultValue = area.value = area.value.trim();
			submit({ comment: area.value });
		});
	}

	private read() {
		this.rating = current(this.dataset.key!, parse(this.dataset.saved));
		const area = this.querySelector('textarea');
		// 書きかけの文は上書きしない。
		if (area && area.value === area.defaultValue) area.value = area.defaultValue = this.rating?.comment ?? '';
		this.show();
	}

	private show() {
		for (const group of this.querySelectorAll<HTMLElement>('.cs-stars')) {
			const stars = starsOf(this.rating, group.dataset.axis);
			for (const button of group.querySelectorAll('button')) {
				const n = Number(button.value);
				button.classList.toggle('on', n <= stars);
				button.setAttribute('aria-pressed', String(n === stars));
			}
		}
		const study = this.querySelector('.cs-study');
		if (!study) return;
		const on = this.rating?.study ?? false;
		study.setAttribute('aria-pressed', String(on));
		study.textContent = on ? '学習カードを依頼中（取り消す）' : '学習カードにする';
		this.querySelector<HTMLElement>('.cs-study-note')!.hidden = !on;
	}

	private status(text: string, keep = false) {
		const el = this.querySelector('.cs-status')!;
		el.textContent = text;
		clearTimeout(this.timer);
		if (!keep) this.timer = window.setTimeout(() => (el.textContent = ''), 4000);
	}
}

/** 「採点済み 3 / 8」の表示。採点すると、その場で数が変わる。数えるのは関心度だけ。 */
class CsProgress extends HTMLElement {
	connectedCallback() {
		const topics: { key: string; saved?: Rating }[] = JSON.parse(this.dataset.topics ?? '[]');
		const show = () => {
			const done = topics.filter((t) => starsOf(current(t.key, t.saved)) > 0).length;
			this.querySelector('b')!.textContent = `${done} / ${topics.length}`;
		};
		show();
		addEventListener('chrono:rated', show);
	}
}

if (!customElements.get('cs-rating')) {
	customElements.define('cs-rating', CsRating);
	customElements.define('cs-progress', CsProgress);
	flush().catch(() => {});
}
