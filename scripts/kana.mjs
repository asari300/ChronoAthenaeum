// 発音記号から、課に書くカタカナ（kana）を作る。
//   node scripts/kana.mjs tr /ɟyzel/ …            1つずつ作る
//   node scripts/kana.mjs <課の index.md…>        課の単語と文の分を出す。書いてある kana と違えば知らせる
import fs from 'node:fs';
import { KANA_LANGS, fromIpa, kanaMark, plain } from '../lib/kana.mjs';
import { parsePage } from '../lib/stacks.mjs';

const [first, ...rest] = process.argv.slice(2);
if (KANA_LANGS.includes(first)) for (const ipa of rest) console.log(`${ipa}\t${plain(fromIpa(ipa, first))}\t${kanaMark(fromIpa(ipa, first))}`);
else if (first) {
	for (const file of [first, ...rest]) {
		const { data } = parsePage(fs.readFileSync(file, 'utf8'));
		const lang = data.task.replace('lang-', '');
		if (!KANA_LANGS.includes(lang)) { console.log(`${file}: カタカナにしない言語です`); continue; }
		for (const x of [...data.lesson.words, ...data.lesson.sentences]) {
			const kana = plain(fromIpa(x.ipa, lang));
			console.log(`${x.kana === kana ? '合う　' : x.kana ? `違う（いま ${x.kana}）` : '未記入'}  ${x.text}  ${x.ipa}  kana: ${kana}`);
		}
	}
} else {
	console.error(`使い方: node scripts/kana.mjs <${KANA_LANGS.join('|')}> </発音記号/…>  /  node scripts/kana.mjs <課の index.md…>`);
	process.exit(1);
}
