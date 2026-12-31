// 手元のコピーを最新にして、サイトを作り直す。採点があれば先に WanderersStacks へ送る。
//   npm run update-site
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { syncRatings } from '../lib/ratings.mjs';
import { ROOT } from '../lib/stacks.mjs';

const run = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const read = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const stacks = path.join(ROOT, 'WanderersStacks');

const lock = () => read(['rev-parse', 'HEAD:package-lock.json'], ROOT);
const before = lock();
run('git', ['pull', '--ff-only']);
if (!fs.existsSync(path.join(stacks, '.git'))) run('git', ['submodule', 'update', '--init']);

await syncRatings(stacks);

if (lock() !== before) run('npm', ['ci']);
run('npm', ['run', 'build']);
