// 過去の日を、あとから作ったページ。日の index.md の backfilled に、書いた日を残す。
// 毎朝の記事と取り違えないよう、ページに印を出し、未採点のお知らせと「済 / 蒐集」には数えない。

/** 日付 → あとから書いた日。毎朝の回で作った日は入らない。 */
export const backfilledDays = (pages) =>
	new Map(pages.filter((p) => p.data?.level === 'day' && p.data.backfilled).map((p) => [p.data.date, p.data.backfilled]));
