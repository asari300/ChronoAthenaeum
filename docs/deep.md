# 動くスライド（marimo と manim）

基盤技術のうち土曜と日曜の分を、初めての人向けのスライドと動画でも説明します。元のファイルも、書き出したものも、非公開の WanderersStacks の `deep/` に置きます。

毎日にしないのは、読む量を抑えるためです。スライドのある日は記事を1件減らしますが、スライドは5〜8分かかるので、全部見る日は合わせて約18分になります。曜日と数え方は `scripts/plan.mjs` の `DEEP_DAYS` と `DEEP_COST` で変えられます。

## 準備

Linux では、manim に pango と cairo が要ります。日本語の文字には IPA ゴシックを使います。

```sh
sudo apt-get install -y libpango1.0-dev libcairo2-dev pkg-config fonts-ipafont-gothic
python3 -m venv ~/.venvs/chrono
~/.venvs/chrono/bin/pip install -r lab/requirements.txt
export MARIMO=~/.venvs/chrono/bin/marimo MANIM=~/.venvs/chrono/bin/manim
```

準備は1分ほど、書き出しは1件15秒ほどです。LaTeX は要りません。数式は marimo の側に書きます。

## 作り方

1. `WanderersStacks/deep/<年>/<日付>__<テーマ>__<トピック>/` を作り、直近のものから `slides.py`、`scenes.py`、`layouts/slides.slides.json` を写して書き換えます。
2. `deep.yaml` に `title`、`model`、`minutes` を書きます。
3. `npm run deep -- <日付>/<テーマ>/<トピック>` で書き出します。スライドだけ直したときは `--slides` を付けます。
4. `npm run build` を通し、`npm run serve` で開いて、全部のスライドと動画を見ます。

## 決まり

- 8〜12枚、読む時間は5〜8分。1枚に1つの内容。
- 順番は、困っていたこと、考え方（動画）、小さな数字で手で計算、式と記号の意味、何と引き換えか、確かめる問い。
- 前提の知識を求めない。初めて出る言葉は、その場で言い換える。
- 数字の例はノートブックの中で計算する。説明のために決めた値は、そう書く。
- 動画は1〜3本、1本20秒まで。色だけで区別しない。動画が見られなくても分かるように、見出しの下に1文で内容を書く。
- 論文の図や表は写さない。出典は最後の1枚に書く。
- 動画は `<video src="名前.mp4">` で隣のファイルを指す。1ファイル20MiBまで（Cloudflare の上限は25MiB）。

## 大きさ

1件で約1MBです。週に2件なら、年に約100MB増えます。

## 外から読み込むもの

スライドと単語の分析は、marimo の表示部品を `cdn.jsdelivr.net` から読みます。単語の分析は、`wasm.marimo.app` と `pypi.org` からも Python の部品を読みます。集めた文章がそれらへ送られることはありませんが、オフラインでは開けません。
