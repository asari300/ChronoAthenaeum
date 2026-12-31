// 発音記号を、辞書から作られた表で引く。記憶で書かないための道具。
//   node scripts/ipa.mjs lang-ru дом вода        候補を出す
//   node scripts/ipa.mjs --check <課の index.md>   課の単語を表と比べる
// 表は WikiPron（英語版 Wiktionary から抜き出したもの、CC BY-SA）と ipa-dict。版を固定して、手元に一度だけ取得する。
// WikiPron には強勢の印が無い。強勢は、ipa-dict、綴りの規則、辞書の見出しで確かめる。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parsePage } from '../lib/stacks.mjs';

const CACHE = process.env.CHRONO_CACHE ?? path.join(os.homedir(), '.cache/chrono-athenaeum');
const REPOS = {
	wikipron: { url: 'https://github.com/CUNY-CL/wikipron', sha: 'd282e848a211ea31cfd730f0ced8bc8cdab9e83d' },
	'ipa-dict': { url: 'https://github.com/open-dict-data/ipa-dict', sha: '972cd67dd5f96bc5660e28070cde26e3928abcd7' },
};
const wp = (name) => ['wikipron', `data/scrape/tsv/${name}.tsv`];
export const TABLES = {
	'lang-en': [wp('eng_latn_us_broad'), ['ipa-dict', 'data/en_US.txt']],
	'lang-de': [wp('deu_latn_broad'), ['ipa-dict', 'data/de.txt']],
	'lang-fr': [wp('fra_latn_broad'), ['ipa-dict', 'data/fr_FR.txt']],
	'lang-es': [wp('spa_latn_ca_broad'), ['ipa-dict', 'data/es_ES.txt']],
	'lang-ru': [wp('rus_cyrl_narrow')],
	'lang-tr': [wp('tur_latn_broad'), wp('tur_latn_narrow')],
	'lang-el': [wp('ell_grek_broad')],
	'lang-grc': [wp('grc_grek_broad')],
	'lang-ja': [wp('jpn_hani_narrow'), wp('jpn_hira_narrow')],
};

function checkout(repo) {
	const { url, sha } = REPOS[repo];
	const dir = path.join(CACHE, `${repo}-${sha.slice(0, 7)}`);
	if (fs.existsSync(path.join(dir, 'ready'))) return dir;
	const files = Object.values(TABLES).flat().filter(([r]) => r === repo).map(([, f]) => `/${f}`);
	fs.mkdirSync(dir, { recursive: true });
	const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
	git('init', '-q');
	git('fetch', '-q', '--depth', '1', '--filter=blob:none', url, sha);
	git('config', 'remote.origin.url', url);
	git('config', 'remote.origin.promisor', 'true');
	git('sparse-checkout', 'set', '--no-cone', ...files);
	git('checkout', '-q', sha);
	fs.writeFileSync(path.join(dir, 'ready'), '');
	return dir;
}

const read = new Map();
const lines = (repo, file) => {
	const at = path.join(checkout(repo), file);
	return read.get(at) ?? read.set(at, `\n${fs.readFileSync(at, 'utf8')}`).get(at);
};

export function lookup(task, word) {
	const forms = [...new Set([word, word.toLowerCase()].map((w) => w.normalize('NFC')))];
	return (TABLES[task] ?? []).flatMap(([repo, file]) => {
		const text = lines(repo, file);
		const out = [];
		for (const form of forms)
			for (let i = text.indexOf(`\n${form}\t`); i >= 0; i = text.indexOf(`\n${form}\t`, i + 1)) {
				const value = text.slice(text.indexOf('\t', i) + 1, text.indexOf('\n', i + 1));
				out.push(...(repo === 'wikipron' ? [value.replaceAll(' ', '')] : value.split(', ').map((v) => v.replaceAll('/', ''))));
			}
		return [...new Set(out)].map((ipa) => ({ from: repo, ipa }));
	});
}

/** 強勢、音節の切れ目、つなぎの印など、表によって書き方が分かれるものを除いて比べる。 */
export function bare(ipa, task) {
	let s = ipa.normalize('NFD').replace(/[/[\]\sˈˌ.‿\u0361\u032f\u0329\u031a]/g, '').replaceAll('g', 'ɡ');
	if (task === 'lang-en') s = s.replace(/ɹ/g, 'r').replace(/ɝ|ɜr|ɜ˞|ɚ|ər/g, 'ɚ').replace(/ʌ/g, 'ə').replace(/ɔ/g, 'ɑ').replace(/ː/g, '').replace(/aɪ|aj/g, 'ai').replace(/aʊ|aw/g, 'au').replace(/eɪ|ej/g, 'ei').replace(/oʊ|ow/g, 'ou');
	if (task === 'lang-de') s = s.replace(/[ʁʀɐ]|ər/g, 'r').replace(/ər/g, 'r').replace(/ən/g, 'n');
	if (task === 'lang-es') s = s.replace(/β/g, 'b').replace(/ð/g, 'd').replace(/ɣ/g, 'ɡ').replace(/j/g, 'i').replace(/w/g, 'u');
	return s;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const [first, ...rest] = process.argv.slice(2);
	if (first === '--check') {
		let bad = 0;
		for (const file of rest) {
			const { data } = parsePage(fs.readFileSync(file, 'utf8'));
			for (const w of data.lesson.words) {
				const words = w.text.split(/\s+/);
				const found = words.length === 1 ? lookup(data.task, w.text) : [];
				const same = found.some((f) => bare(f.ipa, data.task) === bare(w.ipa, data.task));
				if (same) console.log(`合う      ${w.text} ${w.ipa}`);
				else if (w.composed) console.log(`組み立て  ${w.text} ${w.ipa}${found.length ? `  表: ${found.map((f) => f.ipa).join('、')}` : ''}`);
				else {
					bad++;
					console.log(`${found.length ? '違う    ' : '表に無い'}  ${w.text} ${w.ipa}${found.length ? `  表: ${found.map((f) => f.ipa).join('、')}` : ''}`);
				}
			}
		}
		if (bad) {
			console.error(`${bad}件を直してください。表に無い語は、別の辞書で確かめるか、規則から組み立てて composed: true を付けます`);
			process.exit(1);
		}
	} else if (TABLES[first] && rest.length) {
		for (const word of rest) {
			const found = lookup(first, word);
			console.log(`${word}\t${found.length ? found.map((f) => `${f.ipa}（${f.from}）`).join('  ') : '表に無い'}`);
		}
	} else {
		console.error('使い方: node scripts/ipa.mjs <lang-…> <単語…>  /  node scripts/ipa.mjs --check <課の index.md…>');
		process.exit(1);
	}
}
