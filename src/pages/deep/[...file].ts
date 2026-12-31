// 深掘りのスライドと動画を、書き出したまま配る。
import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { readDeep } from '../../../lib/deep.mjs';
import { STACKS } from '../../../lib/stacks.mjs';

export const getStaticPaths = () =>
	readDeep(STACKS).flatMap((d) => d.files.map((f) => ({ params: { file: `${d.key}/${f}` }, props: { at: path.join(d.dir, f) } })));

export const GET: APIRoute = ({ props }) =>
	new Response(new Uint8Array(fs.readFileSync(props.at)), {
		headers: { 'content-type': props.at.endsWith('.mp4') ? 'video/mp4' : 'text/html; charset=utf-8' },
	});
