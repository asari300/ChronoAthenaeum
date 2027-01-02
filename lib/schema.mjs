// 蒐集物の frontmatter の形。サイトのビルドと scripts/validate.mjs の両方がこれを使う。
import { COUNTRY, OPENNESS } from './origin.mjs';
import { NATURE } from './tracks.mjs';

/** 例: Claude/Sonnet5.6、Gemini/Neon */
export const MODEL = /^([A-Za-z0-9][\w .-]*\/[A-Za-z0-9][\w .:-]*|不明)$/;

/** この日から、担当のテーマを「無し」で終わらせない。 */
export const NO_EMPTY_FROM = '2027-01-01';

export const LEVELS = ['day', 'task', 'topic', 'lesson', 'story', 'origin', 'weekly', 'monthly', 'ratings'];

/** @param {typeof import('astro/zod').z} z */
export function stackFields(z) {
	const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
	const stamp = z.string().datetime({ offset: true });
	const url = z.string().regex(/^https:\/\/[^\s<>"']+$/, 'https:// で始まる URL にしてください');
	const line = z.string().trim().min(1).regex(/^[^\n$`]*$/, '1行で、$ と ` を使わずに書いてください').refine((s) => !s.includes('**') && !s.includes('{{'), '** と {{ は使えません');
	const source = z.object({
		title: z.string().min(1),
		url,
		publisher: z.string().optional(),
		published: z.string().optional(),
		retrieved: stamp,
		kind: z.enum(['primary', 'secondary']).default('primary'),
		/** 出どころの国。決め方は collect/prompts/daily.md */
		countries: z.array(z.string().regex(COUNTRY, '国は JP のような2文字、INT、不明 のどれかです')).min(1),
	});
	return z.object({
		level: z.enum(LEVELS),
		/** 日のページと、その下のタスク・トピック・原文 */
		date: date.optional(),
		task: z.string().optional(),
		section: z.string().optional(),
		/** カードに出す短い要約 */
		summary: z.string().optional(),
		/** 過去の日をあとから作ったときの、書いた日。日の index.md だけに書く（lib/backfill.mjs） */
		backfilled: date.optional(),
		/** 同じ日に別に足した回の番号（2 から）。日のページで分けて見せる。テーマのページだけに書く */
		part: z.number().int().min(2).max(9).optional(),
		/**
		 * タスクの結果。
		 *   ok       新しい動きがあった
		 *   lookback 前回から新しい動きが無く、過去の出来事を1件取り上げた
		 *   failed   確かめられなかった
		 *   none     何も載せない。2026年までの記録だけ（NO_EMPTY_FROM から使えない）
		 */
		status: z.enum(['ok', 'lookback', 'none', 'failed']).optional(),
		/** 過去の出来事を取り上げたトピックだけに書く。ニュースと取り違えないよう、ページと統計で分ける */
		lookback: z
			.object({
				/** 出来事の日。分かるところまで（2024、2024-03、2024-03-29） */
				date: z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/),
				/** 出来事の名前。同じ出来事を二度取り上げないための目印。例: xz-utils-backdoor-2024 */
				id: z.string().regex(/^[a-z0-9-]{3,80}$/),
			})
			.strict()
			.optional(),
		/** どの時刻までの更新を確かめたか。次回はここから先を見る。 */
		checkedUntil: stamp.optional(),
		/** 編集側の見立て。個人の採点（ratings/）とは別物 */
		impact: z.number().int().min(1).max(5).optional(),
		impactReason: z.string().optional(),
		/** confirmed = 一次情報で確かめた、partial = 一部未確認 */
		certainty: z.enum(['confirmed', 'partial']).optional(),
		/** 取り上げた技術が、どこまで公開されているか */
		openness: z.enum(Object.keys(OPENNESS)).optional(),
		tags: z.array(z.string()).default([]),
		/** オントロジーマップの、どの点についての記事か。map/nodes の id。書き方は collect/prompts/map.md */
		about: z.array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)).max(8).optional(),
		/** 記事を書いたモデル。「提供元/モデル」。分からないときは 不明。複数で書いたら並べる */
		model: z.array(z.string().regex(MODEL, 'モデルは Claude/Sonnet5.6 のような形か、不明 です')).min(1).optional(),
		foundationId: z.string().optional(),
		/** 語学の課（level: lesson）だけ。書き方は collect/prompts/languages.md */
		lesson: z
			.object({
				/** collect/languages/<テーマ>.yaml の id */
				unit: z.string().regex(/^[a-z0-9-]+$/),
				/** その言語で何回目の課か */
				number: z.number().int().min(1),
				words: z
					.array(
						z
							.object({
								text: line,
								/** かな、ラテン文字への書き換えなど。要る言語だけ */
								reading: line.optional(),
								/** 邦訳。日本語の課では意味 */
								ja: line,
								ipa: line,
								/** カタカナの発音。英語と日本語のほかの課で書く（lib/kana.mjs） */
								kana: line.optional(),
								/** 品詞。名詞の性も書く */
								kind: line,
								note: line.optional(),
								/** 意味を確かめた辞書か教材の URL */
								source: line,
								/** 発音記号を辞書の表から写せず、規則から組み立てたとき */
								composed: z.boolean().optional(),
							})
							.strict(),
					)
					.min(4)
					.max(12),
				sentences: z
					.array(
						z
							.object({
								text: line,
								ja: line,
								ipa: line,
								kana: line.optional(),
								note: line.optional(),
								/** 自分で作った文なら「作例」、引用なら URL */
								source: line,
								/** 穴にする部分と、その誤答 */
								blank: line,
								wrong: z.array(line).length(3),
								/** 訳を選ぶ問題の誤答 */
								mistranslations: z.array(line).length(3),
							})
							.strict(),
					)
					.min(1)
					.max(8),
			})
			.strict()
			.optional(),
		/** 趣味の話（level: story）だけ。書き方は collect/prompts/hobby.md */
		story: z
			.object({
				/** 話の目印。同じ話を二度取り上げないために使う。例: yamata-no-orochi、scp-173 */
				id: z.string().regex(/^[a-z0-9-]{3,80}$/),
				nature: z.enum(Object.keys(NATURE)),
			})
			.strict()
			.optional(),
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
