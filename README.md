# 黄昏蒐集館 / ChronoAthenaeum

技術とニュースを毎朝集め、読み、採点し、学び直すための個人用サイトです。Astro Starlight と Nord テーマで作っています。

このリポジトリは**機能だけ**を持ちます。集めた文章、採点、コメント、学習カード、動くスライドは、非公開のサブモジュール `WanderersStacks` にあります。

## ページの階層

最新 → 日 → テーマ → トピック → 原文の情報

一覧の☆は関心度です。トピックのページでは、関心度、重要度、好み、未知度の4つの軸に付けられます。☆はすぐに保存されます。軸は `lib/rating-key.mjs` の `AXES` で増やせます。「学習カードにする」を押すと、次の朝の回で四択のカードができます。未知度が☆3なら4問、☆4なら7問、☆5なら10問、前提の用語や記号を問う基礎の問題が先に加わります。カードは Anki にも読み込めます。名前を変える前（2026年12月31日の昼まで）に取り込んだデッキは「時流蒐集院」という名前なので、Anki の側で「黄昏蒐集館」に変えると、学習の記録を残したまま1つにまとまります。

週、月、これまでの統計では、分野、出どころの国、公開の度合い、書いたモデルごとに、件数と☆を見られ、☆の軸を切り替えられます。「よく出る言葉」は marimo のノートブックで、ブラウザの中だけで動きます。土曜と日曜の基盤技術には、marimo と manim で作った動くスライドが付きます。

## 手元で動かす

Node.js 22.23.4 以降が要ります。

```sh
git clone --recurse-submodules https://github.com/asari300/ChronoAthenaeum.git
cd ChronoAthenaeum
npm ci
npm start            # 組み立てて http://localhost:4327/ で開く
npm run update-site  # 採点を送り、最新の蒐集物を取り込んで組み立て直す
```

## 中身

| 場所 | 役割 |
| --- | --- |
| `collect/tasks.yaml` | 何を、どの曜日に集めるか |
| `collect/foundations.yaml` | 技術紹介で順番に取り上げる候補 |
| `collect/prompts/` | 定期実行の手順 |
| `scripts/plan.mjs` | その日のテーマ、見る期間、件数の配分 |
| `scripts/validate.mjs` | 蒐集物の検査。通らなければ組み立てない |
| `scripts/summarize-ratings.mjs` | 週末の採点まとめ |
| `src/`、`lib/` | サイトの表示と、共通の処理 |
| `lab/` | 単語の分析（marimo）。書き出しは `npm run lab` |
| `worker/` | Cloudflare の入口。本人のログインを確かめ、採点を書き込む |
| `docs/` | [Cloudflare の準備](docs/cloudflare.md)、[定期実行の登録](docs/routines.md)、[動くスライド](docs/deep.md) |

## 公開の親に入れないもの

- 集めた文章、採点、コメント、学習カード、動くスライド
- 分析ノートブックの実行結果（`npm run lab` は実行せずに書き出す）
- 組み立てたサイト（`dist/`）
- トークン、メールアドレス、Cloudflare の識別子

配信の処理は `WanderersStacks` 側の GitHub Actions で動かします。公開リポジトリの Actions は記録をだれでも読めるため、こちらには置きません。

## ハッシュ形式

2つのリポジトリは、どちらも SHA-256 形式です。サブモジュールは親と同じ形式でなければ登録できません。形式は作ったあとに変えられないので、作り直すときは両方をそろえてください。
