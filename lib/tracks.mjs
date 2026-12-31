// 技術のニュースとは別のまとまり。テーマの id の頭で見分ける（ブラウザでも使うので、Node だけの機能は使わない）。
//   lang-…   語学。1回が1つの課（level: lesson）
//   hobby-…  趣味。1つの話が1つの記事（level: story）
// どちらも、日のページで分けて並べ、「済 / 蒐集」、未採点のお知らせ、技術の統計には数えない。

export const TRACKS = [
	{ id: 'language', label: '語学', prefix: 'lang-', level: 'lesson' },
	{ id: 'hobby', label: '趣味', prefix: 'hobby-', level: 'story' },
];
/** 日 → テーマ の下に置く記事の種類 */
export const ITEM_LEVELS = ['topic', ...TRACKS.map((t) => t.level)];

/** テーマの id か、「日付/テーマ/…」のキーを渡す。技術のニュースなら undefined。 */
export const trackOf = (id = '') => {
	const task = /^\d{4}-/.test(id) ? (id.split('/')[1] ?? '') : id;
	return TRACKS.find((t) => task.startsWith(t.prefix));
};

/** 趣味の話の性質。ページに必ず出し、事実の記事と取り違えないようにする。 */
export const NATURE = {
	fiction: { label: '創作', note: '創作です。実際の出来事や組織ではありません。' },
	myth: { label: '神話', note: '神話として伝わる話です。伝える文献によって筋が違うことがあります。' },
	folklore: { label: '民間伝承', note: '言い伝えです。事実として確かめられたものではありません。' },
	netlore: { label: 'ネットロア', note: 'インターネットで広まった話です。出どころと、分かっていることは本文にあります。' },
};
