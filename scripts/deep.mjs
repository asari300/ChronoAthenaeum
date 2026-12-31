// 深掘りの動画とスライドを書き出す。
//   npm run deep -- 2026-12-31/foundations/attention-is-all-you-need
//   npm run deep -- <対象> --slides   スライドだけ
// 要るもの: marimo と manim（docs/deep.md）。MARIMO と MANIM で実行ファイルを指せる。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deepDir, readDeep } from '../lib/deep.mjs';
import { STACKS } from '../lib/stacks.mjs';

const [key, flag] = process.argv.slice(2);
const dir = deepDir(STACKS, key ?? '');
function run(cmd, args) {
	try {
		execFileSync(cmd, args, { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
	} catch (error) {
		if (error.code !== 'ENOENT') throw error;
		console.error(`${cmd} がありません。入れ方は docs/deep.md にあります`);
		process.exit(1);
	}
}

if (flag !== '--slides' && fs.existsSync(path.join(dir, 'scenes.py'))) {
	const media = fs.mkdtempSync(path.join(os.tmpdir(), 'deep-'));
	run(process.env.MANIM ?? 'manim', ['-qm', '-a', '-v', 'WARNING', '--progress_bar', 'none', '--disable_caching', '--media_dir', media, 'scenes.py']);
	for (const f of fs.readdirSync(dir)) if (f.endsWith('.mp4')) fs.rmSync(path.join(dir, f));
	const out = path.join(media, 'videos/scenes/720p30');
	for (const f of fs.readdirSync(out)) if (f.endsWith('.mp4')) fs.copyFileSync(path.join(out, f), path.join(dir, f));
	fs.rmSync(media, { recursive: true });
}
run(process.env.MARIMO ?? 'marimo', ['export', 'html', 'slides.py', '--no-include-code', '-o', 'index.html', '-f']);

fs.rmSync(path.join(dir, '__marimo__'), { recursive: true, force: true });

const made = readDeep(STACKS).find((d) => d.dir === dir);
if (made.error) throw new Error(made.error);
for (const f of made.files) console.log(`${f} ${(fs.statSync(path.join(dir, f)).size / 1024).toFixed(0)}KB`);
