import { current, flush, refresh, save, type Rating } from './rating-store';

class CsRating extends HTMLElement {
	private stars = 0;
	private comment = '';
	private study = false;
	private timer?: number;

	connectedCallback() {
		const { key, title = '', impact } = this.dataset;
		if (!key) return;
		this.read();
		// 1つのトピックを開いているときだけ、最新を取りに行く（一覧では件数分の通信になるため）。
		if (!this.classList.contains('compact')) refresh(key).then(() => this.read(), () => {});
		addEventListener('chrono:rated', (e) => {
			if ((e as CustomEvent).detail === key) this.read();
		});

		const submit = async () => {
			this.show();
			this.status('保存中…');
			const sent = save({ key, title, impact: Number(impact) || undefined, stars: this.stars, comment: this.comment, study: this.study });
			dispatchEvent(new CustomEvent('chrono:rated', { detail: key }));
			try {
				await sent;
				this.status('保存しました');
			} catch (error) {
				this.status(`この端末に残しました。次に開いたとき送り直します（${(error as Error).message}）`, true);
			}
		};

		for (const button of this.querySelectorAll<HTMLButtonElement>('.cs-stars button')) {
			button.addEventListener('click', () => {
				const value = Number(button.value);
				this.stars = value === this.stars ? 0 : value; // 同じ☆をもう一度押すと取り消す
				submit();
			});
		}
		this.querySelector('.cs-study')?.addEventListener('click', () => {
			this.study = !this.study;
			submit();
		});
		this.querySelector('form')?.addEventListener('submit', (e) => {
			e.preventDefault();
			this.comment = this.querySelector('textarea')!.value.trim();
			submit();
		});
	}

	private read() {
		const { key, stars, comment, updated, study, title = '' } = this.dataset;
		const built: Rating | undefined = updated
			? { key: key!, title, stars: Number(stars), comment: comment ?? '', study: study === '1', updatedAt: updated }
			: undefined;
		const saved = current(key!, built);
		this.stars = saved?.stars ?? 0;
		this.comment = saved?.comment ?? '';
		this.study = saved?.study ?? false;
		const area = this.querySelector('textarea');
		// 書きかけの文は上書きしない。
		if (area && area.value === area.defaultValue) area.value = area.defaultValue = this.comment;
		this.show();
	}

	private show() {
		for (const button of this.querySelectorAll<HTMLButtonElement>('.cs-stars button')) {
			const n = Number(button.value);
			button.classList.toggle('on', n <= this.stars);
			button.setAttribute('aria-pressed', String(n === this.stars));
		}
		const study = this.querySelector('.cs-study');
		if (!study) return;
		study.setAttribute('aria-pressed', String(this.study));
		study.textContent = this.study ? '学習カードを依頼中（取り消す）' : '学習カードにする';
		this.querySelector<HTMLElement>('.cs-study-note')!.hidden = !this.study;
	}

	private status(text: string, keep = false) {
		const el = this.querySelector('.cs-status')!;
		el.textContent = text;
		clearTimeout(this.timer);
		if (!keep) this.timer = window.setTimeout(() => (el.textContent = ''), 4000);
	}
}

/** 「採点 3 / 8」の表示。採点すると、その場で数が変わる。 */
class CsProgress extends HTMLElement {
	connectedCallback() {
		const topics: { key: string; stars: number; updated: string }[] = JSON.parse(this.dataset.topics ?? '[]');
		const show = () => {
			const done = topics.filter((t) => {
				const built = t.updated ? ({ key: t.key, title: '', comment: '', stars: t.stars, updatedAt: t.updated } as Rating) : undefined;
				return (current(t.key, built)?.stars ?? 0) > 0;
			}).length;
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
