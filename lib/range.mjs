// iPhone と iPad の Safari は、動画を少しずつ取り寄せる（Range）ことができないと再生しない。
/** @returns {{start:number,end:number}|undefined|null} undefined = 全部を返す、null = 範囲が正しくない */
export function byteRange(header, size) {
	const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
	if (!m || (!m[1] && !m[2])) return undefined;
	const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
	const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
	return start > end || start >= size ? null : { start, end };
}
