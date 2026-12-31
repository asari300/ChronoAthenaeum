// 日付の計算。サイトの「1日」は日本時間で区切る。
const JST = 9 * 3600 * 1000;

export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** 日本時間の今日を YYYY-MM-DD で返す。 */
export const todayJst = (now = new Date()) => new Date(now.getTime() + JST).toISOString().slice(0, 10);

/** ISO 日時（または Date）が日本時間で何日かを返す。 */
export const jstDate = (value) => todayJst(new Date(value));

export const addDays = (date, n) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** 日本時間でその日が始まる時刻を、ISO の UTC で返す。 */
export const dayStart = (date) => new Date(Date.parse(`${date}T00:00:00Z`) - JST).toISOString();

/** 月曜=1 … 日曜=7 */
export const isoWeekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** ISO 週番号。例: 2026-12-31 → 2026-w53 */
export function isoWeek(date) {
	const thursday = addDays(date, 4 - isoWeekday(date));
	const year = thursday.slice(0, 4);
	const days = (Date.parse(`${thursday}T00:00:00Z`) - Date.parse(`${year}-01-01T00:00:00Z`)) / 86400000;
	return `${year}-w${String(Math.floor(days / 7) + 1).padStart(2, '0')}`;
}

/** ISO 週の月曜と日曜。 */
export function weekRange(week) {
	const m = /^(\d{4})-w(\d{2})$/i.exec(week);
	if (!m) throw new Error(`週は 2026-w53 の形で指定してください: ${week}`);
	const jan4 = `${m[1]}-01-04`;
	const monday = addDays(jan4, 1 - isoWeekday(jan4) + (Number(m[2]) - 1) * 7);
	if (isoWeek(monday) !== week.toLowerCase()) throw new Error(`存在しない週です: ${week}`);
	return { from: monday, to: addDays(monday, 6) };
}

export const previousMonth = (date) => addDays(`${date.slice(0, 7)}-01`, -1).slice(0, 7);

const WEEKDAYS = ['月', '火', '水', '木', '金', '土', '日'];
export const labelDate = (date) =>
	`${Number(date.slice(0, 4))}年${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日（${WEEKDAYS[isoWeekday(date) - 1]}）`;

/** 並べて見せる日付。いちばん新しい日と同じ年なら、年を省く。 */
export const labelNear = (date, latest) => (date.slice(0, 4) === latest.slice(0, 4) ? labelDate(date).replace(/^\d+年/, '') : labelDate(date));
