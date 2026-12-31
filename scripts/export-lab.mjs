// 分析ノートブックを、サイトに埋め込める HTML にする。lab/ を変えたときだけ実行し、結果もコミットする。
//   npm run lab     marimo は `uvx marimo` か、環境変数 MARIMO で指した実行ファイルを使う
// --no-execute: 実行結果を含めない（公開のリポジトリに集めた文章を入れないため）。
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from '../lib/stacks.mjs';

const [cmd, ...pre] = process.env.MARIMO ? [process.env.MARIMO] : ['uvx', 'marimo==0.26.1'];
execFileSync(
	cmd,
	[...pre, 'export', 'html-wasm', 'lab/words.py', '-o', 'public/lab/words/index.html', '--single-file', '--mode', 'run', '--no-show-code', '--no-execute', '-f'],
	{ cwd: path.resolve(ROOT), stdio: 'inherit' },
);
