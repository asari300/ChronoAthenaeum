// `npm run dev` でも採点を保存できるようにする。
import { ratingsHandler } from './ratings-api.mjs';
import { STACKS } from './stacks.mjs';

export function chronoRatings() {
	return {
		name: 'chrono-ratings',
		hooks: {
			'astro:server:setup': ({ server }) => {
				const handle = ratingsHandler({ stacksDir: STACKS });
				server.middlewares.use((req, res, next) =>
					req.url?.split('?')[0].endsWith('/api/ratings') ? handle(req, res) : next(),
				);
			},
		},
	};
}
