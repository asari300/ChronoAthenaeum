# 定期実行の登録

| 名前 | 時刻（日本時間） | cron | 手順 |
| --- | --- | --- | --- |
| 黄昏蒐集館: 朝の収集 | 毎日 4:10 | `CRON_TZ=Asia/Tokyo 10 4 * * *` | `collect/prompts/daily.md` |
| 黄昏蒐集館: 週末の採点まとめ | 日曜 20:07 | `CRON_TZ=Asia/Tokyo 7 20 * * 0` | `collect/prompts/weekend.md` |

「書いたモデル」の欄には、WanderersStacks の `writer.yaml` に書いた値が入ります。GitHub の画面で `model: Claude/Sonnet5.6` の1行を書いて作ってください。無ければ「不明」になります。環境変数 `CHRONO_MODEL` があれば、そちらを優先します。モデルを変えたら、この値も変えてください。

書き込むのは WanderersStacks だけです。ChronoAthenaeum は公開なので、読むだけなら許可は要りません。

## 曜日ごとの内容と読む量

1日のトピックは7件にそろえます。1件600〜900字、1分に500字で見積もっています。毎日あるのは、LLM、CAE、基盤技術、ソフト2つです。ソフトのうち動きの小さいほうは200〜350字で短く書き、7件には数えません。

| 曜日 | ソフト（1件はふつう、1件は短く） | 言語・分野 | ニュース | ほか | 読む量 |
| --- | --- | --- | --- | --- | ---: |
| 月 | Rumoca、PhysicsNeMo | セキュリティ | LLM、CAE、CV | 週のまとめ | 約14分 |
| 火 | OpenModelica、FMI・FMPy | Python、Physical AI | LLM、CAE、MineCraft | | 約13〜14分 |
| 水 | OpenFOAM、preCICE | JS・TS 言語と道具、Gleam | LLM、CAE、CV | | 約13〜14分 |
| 木 | Rumoca、Buildings・IBPSA | JS・TS フレームワーク、marimo | LLM、CAE、MineCraft | | 約13〜14分 |
| 金 | EnergyPlus、SU2 | Rust、電子工作 | LLM、CAE、CV | | 約13〜14分 |
| 土 | FEniCSx、Elmer FEM | Elixir | LLM、CAE、MineCraft | 動くスライド | 約12分とスライド約6分 |
| 日 | ParaView、Gmsh | Zig | LLM、CAE、CV | 動くスライド、採点（夜） | 約12分とスライド約6分 |

- ソフトは、どれも決めた曜日に必ず確かめます。
- CV は月・水・金・日、MineCraft は火・木・土です。担当でない日の分は、次の担当の日にまとめて見ます。
- 月のまとめが入る1日は、CV か MineCraft を次の回に送ります。
- 新しい動きが無いテーマは、さかのぼって影響の大きかった出来事を1件取り上げます。「過去の出来事」の印と元の日付が付き、統計でも分かれます。

曜日は `collect/tasks.yaml`、件数の配り方は `scripts/plan.mjs` で変えられます。
