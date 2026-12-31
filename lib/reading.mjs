import { trackOf } from './tracks.mjs';

/** 読む文字数。Markdown の記号、URL、コードを除いて数える。日本語は1分に約500字として使う。 */
export const readingChars = (body) =>
	body
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/^(`{3,})[\s\S]*?^\1\s*$/gm, '')
		.replace(/\]\([^)]*\)/g, ']')
		.replace(/https?:\/\/\S+/g, '')
		.replace(/[\s#*`|[\]_>$-]/g, '').length;

/** 読む分数。語学の課は、単語（10秒）、文（20秒）、ふつうの理解度で出る問題（8秒）も見込む。 */
export const readingMinutes = (pages) =>
	pages.reduce((sum, { body, data }) => {
		const { words = [], sentences = [] } = data?.lesson ?? {};
		return sum + readingChars(body ?? '') / 500 + (words.length * 18 + sentences.length * 28) / 60;
	}, 0);

/** 日のページのまとまり。news、part-2 …、language、hobby */
export const groupId = (task, part = 1) => trackOf(task)?.id ?? (part > 1 ? `part-${part}` : 'news');
