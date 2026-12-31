# オントロジーマップ

`/map/` で、1つの項目から周りをたどります。点と線の中身は非公開の `WanderersStacks/map/` にあり、ここには仕組みだけを置きます。

- **項目（神、人物、手法、ソフトなど）:** `map/nodes/**/*.yaml`。線には必ず出典と確かさ（出典あり、解釈、異論あり）が付きます。種類は `collect/ontology.yaml`、書き方は `collect/prompts/map.md`。
- **記事:** タグ、`about`、題と要約に出る名前で、項目に自動でつながります。文章の近い記事は、言葉の重なり（TF-IDF のコサイン類似度）で計算します。
- **言葉:** `map/words/<言語>.jsonl`。下の手順で作り直します。

確かめた線と計算した値は、データの段階から分けています。計算した値は「計算」の印で出し、事実としては扱いません。

ページは1つだけです。データは `/data/map/` に、項目60、記事150、言葉250ずつまとめて置き、開いた所の分だけを読みます。

```sh
node scripts/map.mjs                 # 検査と数
node scripts/map.mjs find 太陽        # id を探す
node scripts/map.mjs path amaterasu hildebrandslied
```

## 言葉のデータを作り直す

辞典が大きく増えたときだけで十分です。資料は合わせて約4GB、取り出しと計算は5分ほどです。Python 3 と NumPy が要ります。

| 使うもの | 何に | 利用条件 |
| --- | --- | --- |
| ConceptNet Numberbatch 19.08 | 意味の近さ（言語をまたぐ300次元のベクトル） | CC BY-SA 4.0 |
| ConceptNet 5.7 | Wiktionary から抜き出した語源 | CC BY-SA 4.0 |
| Universal Dependencies（言語ごとの内訳は `lab/map/words.py` の `BANKS`） | 語の頻度と、一緒に使う語（logDice） | CC BY、CC BY-SA、CC BY-NC-SA |

一部は営利目的に使えないので、公開する場所には置きません。

```sh
mkdir -p data/conceptnet data/ud && cd data
curl -O --output-dir conceptnet https://conceptnet.s3.amazonaws.com/downloads/2019/numberbatch/numberbatch-19.08.txt.gz
curl -O --output-dir conceptnet https://s3.amazonaws.com/conceptnet/downloads/2019/edges/conceptnet-assertions-5.7.0.csv.gz
# 使う Universal Dependencies のリポジトリを ud/ に展開しておく（フォルダ名は UD_<名前> で始まる）
cd conceptnet
zcat numberbatch-19.08.txt.gz | grep -aP '^(\d+ \d+$|/c/(ja|en|el|grc|fr|de|es|ru|tr)/)' > nb.txt
zcat conceptnet-assertions-5.7.0.csv.gz | awk -F'\t' '$2 ~ /^\/r\/Etymologically/' > etym.tsv
zcat conceptnet-assertions-5.7.0.csv.gz | grep -aoP '\t/c/ja/[^/\t]+' | sort | uniq -c | awk '{print $2"\t"$1}' | sed 's#/c/ja/##' > ja.tsv
cd ../..
python3 -I lab/map/words.py data <辞典のフォルダ> WanderersStacks/map
```

辞典の見出しは `<辞典>/lang-<言語>/words/*.jsonl` から読み、訳、発音記号、`links`（出典で確かめた語源や同源の語）も地図に出ます。
