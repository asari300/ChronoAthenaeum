// 蒐集物の frontmatter の形。サイトのビルドと scripts/validate.mjs の両方がこれを使う。
export const LEVELS = ['day', 'task', 'topic', 'origin', 'weekly', 'monthly', 'ratings'];

/** @param {typeof import('astro/zod').z} z */
export function stackFields(z) {
	const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
	const stamp = z.string().datetime({ offset: true });
	const url = z.string().regex(/^https:\/\/[^\s<>"']+$/, 'https:// で始まる URL にしてください');
	const source = z.object({
		title: z.string().min(1),
		url,
		publisher: z.string().optional(),
		published: z.string().optional(),
		retrieved: stamp,
		kind: z.enum(['primary', 'secondary']).default('primary'),
	});
	return z.object({
		level: z.enum(LEVELS),
		/** 日のページと、その下のタスク・トピック・原文 */
		date: date.optional(),
		task: z.string().optional(),
		section: z.string().optional(),
		/** カードに出す短い要約 */
		summary: z.string().optional(),
		/** タスクの結果。none = 確かめたが大きな動きなし、failed = 確かめられなかった */
		status: z.enum(['ok', 'none', 'failed']).optional(),
		/** どの時刻までの更新を確かめたか。次回はここから先を見る。 */
		checkedUntil: stamp.optional(),
		/** 編集側の見立て。個人の採点（ratings/）とは別物 */
		impact: z.number().int().min(1).max(5).optional(),
		impactReason: z.string().optional(),
		/** confirmed = 一次情報で確かめた、partial = 一部未確認 */
		certainty: z.enum(['confirmed', 'partial']).optional(),
		tags: z.array(z.string()).default([]),
		foundationId: z.string().optional(),
		sources: z.array(source).default([]),
		original: z
			.object({
				title: z.string().min(1),
				url,
				authors: z.string().optional(),
				publisher: z.string().optional(),
				published: z.string().optional(),
				identifier: z.string().optional(),
				license: z.string().default('未確認'),
				licenseUrl: url.optional(),
				/** 全文を載せているか。許諾が明らかな場合だけ true */
				fulltext: z.boolean().default(false),
				retrieved: stamp,
			})
			.optional(),
		period: z.object({ from: date, to: date }).optional(),
	});
}

/** 全文転載を認める許諾。これ以外は要約とリンクだけにする。 */
export const FULLTEXT_LICENSES = /^(CC0|CC BY( |-)|CC BY$|CC BY-SA|Public Domain|MIT|Apache-2\.0|BSD)/i;
