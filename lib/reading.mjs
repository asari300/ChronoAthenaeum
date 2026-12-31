/** 読む文字数。Markdown の記号、URL、コードを除いて数える。日本語は1分に約500字として使う。 */
export const readingChars = (body) =>
	body
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/^(`{3,})[\s\S]*?^\1\s*$/gm, '')
		.replace(/\]\([^)]*\)/g, ']')
		.replace(/https?:\/\/\S+/g, '')
		.replace(/[\s#*`|[\]_>$-]/g, '').length;
