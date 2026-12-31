// `npm run dev` でも採点と学習の進み具合を保存できるようにする。
import { apiHandler, isApi } from './ratings-api.mjs';
import { STACKS } from './stacks.mjs';

export function chronoRatings() {
	return {
		name: 'chrono-ratings',
		hooks: {
			'astro:server:setup': ({ server }) => {
				const handle = apiHandler({ stacksDir: STACKS });
				server.middlewares.use((req, res, next) =>
					isApi(req.url?.split('?')[0]) ? handle(req, res) : next(),
				);
			},
		},
	};
}
