// 英語と日本語のほかの課で、発音記号（ipa）をカタカナにする。
// 課の kana が正。無いときは、ここで作ったものを出す。強く読む所（ˈ、古典ギリシャ語は高い所）は、ここで割り出す。
// 音とカナの対応を変えるときは、WanderersStacks の docs/katakana-pronunciation.md も直す。

/** カタカナで出す言語（tasks.yaml の language.code）。英語は発音記号、日本語は読みのまま */
export const KANA_LANGS = ['de', 'fr', 'es', 'grc', 'ru', 'tr', 'el'];

// 列: a i u e o | 拗音の a u e o（ü は u、トルコ語の ö は o を使う）
const ROWS = Object.fromEntries(
	`
	-  ア イ ウ エ オ ヤ ユ イェ ヨ
	p  パ ピ プ ペ ポ ピャ ピュ ピェ ピョ
	b  バ ビ ブ ベ ボ ビャ ビュ ビェ ビョ
	t  タ ティ トゥ テ ト テャ テュ チェ チョ
	tø タ ティ トゥ テ ト テャ テュ テェ テョ
	d  ダ ディ ドゥ デ ド デャ デュ ジェ ジョ
	dø ダ ディ ドゥ デ ド デャ デュ デェ デョ
	k  カ キ ク ケ コ キャ キュ キェ キョ
	ɡ  ガ ギ グ ゲ ゴ ギャ ギュ ギェ ギョ
	c  キャ キ キュ ケ キョ キャ キュ ケ キョ
	ɟ  ギャ ギ ギュ ゲ ギョ ギャ ギュ ゲ ギョ
	f  ファ フィ フ フェ フォ フャ フュ フィエ フョ
	v  ヴァ ヴィ ヴ ヴェ ヴォ ヴャ ヴュ ヴィエ ヴョ
	s  サ スィ ス セ ソ スャ スュ スェ スョ
	sʲ シャ スィ シュ シェ ショ シャ シュ シェ ショ
	z  ザ ズィ ズ ゼ ゾ ズャ ズュ ズェ ズョ
	zʲ ジャ ズィ ジュ ジェ ジョ ジャ ジュ ジェ ジョ
	ʃ  シャ シ シュ シェ ショ シャ シュ シェ ショ
	ʒ  ジャ ジ ジュ ジェ ジョ ジャ ジュ ジェ ジョ
	ts ツァ ツィ ツ ツェ ツォ ツャ ツュ ツェ ツョ
	tʃ チャ チ チュ チェ チョ チャ チュ チェ チョ
	h  ハ ヒ フ ヘ ホ ヒャ ヒュ ヒェ ヒョ
	ç  ヒャ ヒ ヒュ ヒェ ヒョ ヒャ ヒュ ヒェ ヒョ
	m  マ ミ ム メ モ ミャ ミュ ミェ ミョ
	n  ナ ニ ヌ ネ ノ ニャ ニュ ニェ ニョ
	ɲ  ニャ ニ ニュ ニェ ニョ ニャ ニュ ニェ ニョ
	r  ラ リ ル レ ロ リャ リュ リェ リョ
	ʎ  リャ リ リュ リェ リョ リャ リュ リェ リョ
	j  ヤ イ ユ イェ ヨ ヤ ユ イェ ヨ
	w  ワ ウィ ウ ウェ ウォ ワ ウュ ウェ ウォ
	`
		.trim()
		.split('\n')
		.map((l) => l.trim().split(/\s+/))
		.map(([id, ...kana]) => [id, kana]),
);
/** 同じ行で書く子音 */
const SAME = { g: 'ɡ', ɣ: 'ɡ', β: 'b', θ: 's', ð: 'z', dz: 'z', dʒ: 'ʒ', dʑ: 'ʒ', ʂ: 'ʃ', ʐ: 'ʒ', ɕ: 'ʃ', ʑ: 'ʒ', tɕ: 'tʃ', tʂ: 'tʃ', x: 'h', χ: 'h', ʝ: 'j', ŋ: 'ŋ', l: 'r', ɫ: 'r', ɾ: 'r', ʁ: 'r', ʀ: 'r', ɹ: 'r', ɥ: 'ɥ' };
const BY_LANG = { es: { ð: 'd' }, de: { ð: 'd' } };
const VOWELS = { a: 'a', ɑ: 'a', æ: 'a', ɐ: 'a', ʌ: 'a', i: 'i', ɪ: 'i', u: 'u', ʊ: 'u', ɯ: 'u', ʉ: 'u', e: 'e', ɛ: 'e', o: 'o', ɔ: 'o', ɵ: 'o', ɒ: 'o', y: 'y', ʏ: 'y', ø: 'ø', œ: 'ø', ə: 'ə', ɨ: 'ɨ' };
const LAX = 'ɪʊɛɔaʏœ';

/** 母音の前でない子音 */
const CODA = { p: 'プ', b: 'ブ', t: 'ト', d: 'ド', k: 'ク', ɡ: 'グ', c: 'ク', ɟ: 'グ', f: 'フ', v: 'ヴ', s: 'ス', z: 'ズ', ʃ: 'シュ', ʒ: 'ジュ', ts: 'ツ', tʃ: 'チュ', h: 'フ', ç: 'ヒ', m: 'ム', n: 'ン', ɲ: 'ニュ', r: 'ル', ʎ: 'リュ', j: 'イ', w: 'ウ', ɥ: 'ユ', ŋ: 'ング' };

const vowelColumn = (v, lang) => {
	if (v.nasal) return VOWELS[v.ch] === 'o' ? 4 : 0;
	const id = VOWELS[v.ch];
	if (id === 'ə') return { fr: 2, de: 3 }[lang] ?? 0;
	if (id === 'y') return 6;
	if (id === 'ø') return { fr: 2, tr: 8 }[lang] ?? 3;
	return { a: 0, i: 1, u: 2, e: 3, o: 4, ɨ: 2 }[id];
};
/** 子音＋母音の1音 */
function mora(c, v, lang) {
	const id = VOWELS[v.ch];
	let col = vowelColumn(v, lang);
	if (!c) return (id === 'ø' && lang === 'tr' ? 'オ' : id === 'ɨ' ? 'ウィ' : ROWS['-'][col]) + (v.nasal ? 'ン' : '');
	if (id === 'ɨ') {
		const base = ['ʃ', 'ʒ', 'ts', 'tʃ'].includes(c.row) ? ROWS[c.row][1] : `${ROWS[c.row][2]}ィ`;
		return base;
	}
	if (c.pal && col !== 1) col = { 0: 5, 2: 6, 3: 7, 4: 8 }[col] ?? col;
	const row = c.pal && ROWS[`${c.row}ʲ`] ? `${c.row}ʲ` : id === 'ø' && ROWS[`${c.row}ø`] ? `${c.row}ø` : c.row;
	return ROWS[row][col] + (v.nasal ? 'ン' : '');
}

/** 1語を音に分ける。知らない記号があれば投げる。 */
function phones(word, lang) {
	const out = [];
	let stress = false;
	for (const ch of word.normalize('NFD').replaceAll('c\u0327', 'ç').replace(/[\u0361\u035c‿.ˌ()⁽⁾\-ʔ]/gu, '')) {
		const last = out.at(-1);
		if (ch === 'ˈ') stress = true;
		else if (ch === 'ː' || ch === 'ˑ') { if (last) last.long = ch === 'ː'; }
		else if (ch === 'ʲ') { if (last) last.pal = true; }
		else if (ch === '\u0303') last.nasal = true;
		else if (ch === '\u032f') last.glide = true;
		else if (ch === '\u0329') last.syllabic = true;
		else if (ch === '\u0301' || ch === '\u0302' || ch === '\u030c') last.stress = true;
		else if (/[\u0300-\u036fʰʷˠˤ]/u.test(ch)) continue;
		else if (VOWELS[ch]) { out.push({ v: true, ch, stress }); stress = false; }
		else {
			const pair = last && !last.v && !last.long && !last.pal && { t: 'sʃɕʂ', d: 'zʒʑʐ' }[last.ch]?.includes(ch) && !(lang === 'grc');
			if (pair) { last.ch += ch; last.row = SAME[last.ch] ?? last.ch; }
			else {
				const row = BY_LANG[lang]?.[ch] ?? SAME[ch] ?? ch;
				if (!CODA[row]) throw new Error(`カタカナにできない記号「${ch}」`);
				out.push({ ch, row });
			}
			if (stress) out.at(-1).lead = true;
		}
	}
	return out;
}

/** 母音の前でない子音の書き方 */
function coda(c, before, after, lang) {
	if (c.pal) return { t: 'チ', d: 'ジ', s: 'シ', z: 'ジ' }[c.row] ?? ROWS[c.row]?.[1] ?? CODA[c.row];
	const soft = before?.v ? vowelColumn(before, lang) : undefined;
	switch (c.row) {
		case 'm': return after && ['p', 'b', 'm'].includes(after.row) ? 'ン' : 'ム';
		case 'n': return lang === 'fr' && !after ? 'ヌ' : 'ン';
		case 'ŋ': return after ? 'ン' : 'ング';
		case 'j': return lang !== 'fr' ? 'イ' : VOWELS[before?.ch] === 'i' ? 'ーユ' : 'イユ';
		case 'tʃ': return lang === 'de' ? 'チュ' : 'チ';
		case 'ʒ': return lang === 'tr' && c.ch.length > 1 ? 'ジ' : 'ジュ';
		case 'h': return lang === 'de' && before?.v ? (VOWELS[before.ch] === 'u' && !before.glide ? 'フ' : soft === 0 ? 'ハ' : 'ホ') : 'フ';
		case 'c': case 'ɟ': if (lang === 'tr' && before?.v && ![0, 2, 4].includes(soft)) return ROWS[c.row][soft >= 5 ? 6 : 1];
	}
	return CODA[c.row];
}

/** 1語をカナの1音ずつにする */
function spell(word, lang) {
	const ps = phones(word, lang);
	const alone = ps.filter((p) => p.v && !p.glide).length === 1;
	const out = [];
	const put = (k, strong = false) => k && out.push({ k, strong });
	for (let i = 0; i < ps.length; i++) {
		const p = ps[i];
		const before = ps[i - 1];
		if (p.v) { // 子音の付かない母音
			if (p.glide && before?.v) { put({ i: 'イ', y: 'イ', u: 'ウ', a: 'ア', o: 'オ', e: 'エ' }[VOWELS[p.ch]], p.stress); continue; }
			const k = lang === 'de' && before?.v && /[ʏ]/.test(p.ch) ? 'イ' : mora(null, p, lang);
			put(k + (p.long ? 'ー' : ''), p.stress);
			continue;
		}
		const next = ps[i + 1];
		// 続けて書いた同じ子音と、長い子音
		const twice = next && !next.v && next.ch === p.ch && !p.pal && !next.long;
		if (twice && ps[i + 2]?.v && before) { put(['m', 'n'].includes(p.row) ? 'ン' : 'ッ'); continue; }
		if (p.long && before) put(['m', 'n', 'ɲ'].includes(p.row) ? 'ン' : 'ッ');
		if (lang === 'es' && p.ch === 'r' && before?.v && next?.v) put('ッ');
		const open = before?.v && !before.long && !before.nasal && !before.glide && !before.pal;
		if (lang === 'fr' && open && !next && ['p', 't', 'k'].includes(p.row)) put('ッ');
		if (lang === 'de' && open && LAX.includes(before.ch) && !ps[i - 2]?.v && (before.stress || alone)) {
			const pf = p.ch === 'p' && next?.ch === 'f' && (!ps[i + 2] || ps[i + 2].v);
			const end = !next || (next.v && !next.glide) || next.syllabic;
			if (pf || (end && (['p', 't', 'k', 'ts', 'tʃ', 'ʃ'].includes(p.row) || p.ch === 'x' || (p.ch === 's' && next)))) put('ッ');
		}
		const nextV = next?.v && !next.glide ? next : undefined;
		if (p.row === 'ŋ') {
			if (nextV) { put('ン'); put(mora({ row: 'ɡ' }, nextV, lang) + (nextV.long ? 'ー' : ''), nextV.stress); i++; }
			else put(after(ps, i) ? 'ン' : 'ング');
			continue;
		}
		if (p.row === 'ɥ') { put(nextV ? 'ユ' : 'ユ'); continue; }
		if (p.syllabic) { put(CODA[p.row], p.lead); continue; }
		// 子音＋半母音＋母音
		const g = next;
		const gv = ps[i + 2];
		if (g && gv?.v && !gv.glide && !['j', 'w'].includes(p.row)) {
			const long = gv.long ? 'ー' : '';
			const i_ = (['es', 'fr', 'de'].includes(lang) && g.row === 'j' && g.ch === 'j') || (lang === 'el' && ['ç', 'ʝ', 'j'].includes(g.ch) && p.ch !== 's') || (g.v && g.glide && VOWELS[g.ch] === 'i');
			if (i_) { put(mora(p, { ch: 'i' }, lang)); put(mora(null, gv, lang) + long, gv.stress); i += 2; continue; }
			if (['es', 'fr'].includes(lang) && g.ch === 'w' || (g.v && g.glide && VOWELS[g.ch] === 'u')) {
				const wa = lang === 'fr' && vowelColumn(gv, lang) === 0;
				put(mora(p, { ch: wa ? 'o' : 'u' }, lang)); put((wa ? mora({ row: 'w' }, gv, lang) : mora(null, gv, lang)) + long, gv.stress); i += 2; continue;
			}
			if (g.ch === 'ɥ') { put(mora(p, { ch: 'y' }, lang)); put(mora(null, gv, lang) + long, gv.stress); i += 2; continue; }
		}
		if (nextV) {
			const er = lang === 'de' && nextV.ch === 'ɐ' && !ps[i + 2] && !nextV.stress; // 語末の -er
			put(mora(p, nextV, lang) + (nextV.long || er ? 'ー' : ''), nextV.stress);
			i++;
			continue;
		}
		put(coda(p, before, next, lang));
	}
	return out;
}
const after = (ps, i) => ps[i + 1];

/** 発音記号 → [{ k: カナ, strong: 強く読むか }]。語の間は空白。知らない記号があれば投げる。 */
export function fromIpa(ipa, lang) {
	const words = ipa.replace(/^[/[]|[/\]]$/g, '').trim().split(/\s+/);
	return words.flatMap((w, i) => [...(i ? [{ k: ' ', strong: false }] : []), ...spell(w, lang)]);
}
export const plain = (parts) => parts.map((p) => p.k).join('');

/** 画面に出す発音。カタカナにしない言語では null。課の kana が規則と違えば、印を付けずにそのまま出す。 */
export function kanaOf({ ipa, kana }, lang) {
	if (!KANA_LANGS.includes(lang)) return null;
	let made;
	try { made = fromIpa(ipa, lang); } catch { /* 検査で知らせる */ }
	if (made && (!kana || kana === plain(made))) return made;
	return [{ k: kana ?? ipa, strong: false }];
}
/** カードの文に入れる形。強い所を ** で囲む。 */
export const kanaMark = (parts) => parts.map((p) => (p.strong ? `**${p.k}**` : p.k)).join('');

/** 同じカナになる音の説明。課に出てくる分だけ、画面の下に出す。 */
const TWINS = {
	tr: [[/ɯ/, 'ı は唇を横に引く「ウ」、u は唇を丸める「ウ」です']],
	el: [[/ð/, 'δ は舌先を歯に当てる音（英語 this の th）で、ザ行で書いています'], [/θ/, 'θ は息だけの音（英語 think の th）で、サ行で書いています']],
	es: [[/θ/, 'z と、e・i の前の c は、舌先を歯に当てる音（英語 think の th）で、サ行で書いています'], [/r/, 'rr と語頭の r は、舌を何度もふるわせます']],
	fr: [[/[ɛœ]̃/u, 'in と un の「アン」は口を横に、an と en の「アン」は口を丸く開きます'], [/[øœ]/, 'eu の「ウ」は、唇を丸めて「エ」と言います'], [/ʁ/, 'r は、のどの奥で出します']],
	de: [[/[øœ]/, 'ö は、唇を丸めて「エ」と言います'], [/ʁ/, 'r は、のどの奥で出します']],
	ru: [[/ɕ/, 'щ は、ш より舌を上げた長めの「シ」です']],
	grc: [[/[ptk]ʰ/, 'φ、θ、χ は、息を強く出すパ行、タ行、カ行です']],
};
export const twinNotes = (ipas, lang) => (TWINS[lang] ?? []).filter(([re]) => ipas.some((x) => re.test(x.normalize('NFD')))).map(([, text]) => text);
