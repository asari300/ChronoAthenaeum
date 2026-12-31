// 手元のコピーを最新にして、サイトを作り直す。採点があれば先に WanderersStacks へ送る。
//   npm run update-site
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from '../lib/stacks.mjs';

const run = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const read = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const stacks = path.join(ROOT, 'WanderersStacks');

const lock = () => read(['rev-parse', 'HEAD:package-lock.json'], ROOT);
const before = lock();
run('git', ['pull', '--ff-only']);
run('git', ['submodule', 'update', '--init']);

// サブモジュールは main の最新を使う。採点だけをコミットし、ほかの変更には触れない。
if (read(['status', '--porcelain', '--', 'ratings/items'], stacks)) {
	run('git', ['add', '--', 'ratings/items'], stacks);
	run('git', ['commit', '-m', '採点を保存', '--', 'ratings/items'], stacks);
}
const head = read(['rev-parse', 'HEAD'], stacks);
run('git', ['fetch', 'origin', 'main'], stacks);
run('git', ['checkout', '-B', 'main', head], stacks);
run('git', ['rebase', 'origin/main'], stacks);
if (read(['rev-list', '--count', 'origin/main..HEAD'], stacks) !== '0') run('git', ['push', 'origin', 'HEAD:main'], stacks);

if (lock() !== before) run('npm', ['ci']);
run('npm', ['run', 'build']);
