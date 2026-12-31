import { satteri } from '@astrojs/markdown-satteri';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightThemeNord from 'starlight-theme-nord';
import { chronoRatings } from './lib/astro-ratings.mjs';
import { mathPlugin } from './lib/math.mjs';

export default defineConfig({
	trailingSlash: 'always',
	markdown: { processor: satteri({ features: { math: true }, mdastPlugins: [mathPlugin] }) },
	integrations: [
		starlight({
			title: '黄昏蒐集館',
			description: '技術とニュースを毎朝集め、読み、採点するための書庫',
			locales: { root: { label: '日本語', lang: 'ja' } },
			plugins: [starlightThemeNord()],
			customCss: ['./src/styles/chrono.css'],
			routeMiddleware: './src/route-data.ts',
			components: {
				PageTitle: './src/components/PageTitle.astro',
				MarkdownContent: './src/components/MarkdownContent.astro',
			},
			tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
			head: [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' } }],
			credits: false,
		}),
		chronoRatings(),
	],
});
