import { docsSchema } from '@astrojs/starlight/schema';
import { glob } from 'astro/loaders';
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { pathToFileURL } from 'node:url';
import { stackFields } from '../lib/schema.mjs';
import { STACKS, pageId } from '../lib/stacks.mjs';

const base = pathToFileURL(`${STACKS}/`);

export const collections = {
	// 本文はすべてサブモジュール WanderersStacks にある。
	docs: defineCollection({
		loader: glob({
			base,
			pattern: ['days/**/*.md', 'digests/**/*.md', 'ratings/weekly/*.md'],
			generateId: ({ entry }) => pageId(entry) ?? entry,
		}),
		// 収集テーマの一覧など、蒐集物ではないページも同じ形を通るので、level は必須にしない（検査は validate.mjs）。
		schema: docsSchema({ extend: stackFields(z).partial({ level: true }) }),
	}),
};
