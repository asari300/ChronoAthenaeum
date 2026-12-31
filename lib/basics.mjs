// 学習カードで、未知度に関わらず基礎から始める分野（CV、Physical AI、連成と数値解析、数学）。
// テーマか小分類に basics: true があるもの（collect/tasks.yaml）と、下のタグがある記事。
const TAGS = new Set(['連成', 'マルチフィジックス', 'MultiPhysics', '数学', '数値計算', '有限要素法', '有限体積法']);

export function fromBasics(data, tasks) {
	const task = tasks.find((t) => t.id === data?.task);
	if (!task) return false;
	return !!(task.basics || task.sections?.find((s) => s.id === data.section)?.basics || data.tags?.some((t) => TAGS.has(t)));
}
