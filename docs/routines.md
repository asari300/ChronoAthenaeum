# 定期実行の登録

| 名前 | 時刻（日本時間） | cron | 手順 |
| --- | --- | --- | --- |
| 時流蒐集院: 朝の収集 | 毎日 4:10 | `CRON_TZ=Asia/Tokyo 10 4 * * *` | `collect/prompts/daily.md` |
| 時流蒐集院: 週末の採点まとめ | 日曜 20:07 | `CRON_TZ=Asia/Tokyo 7 20 * * 0` | `collect/prompts/weekend.md` |

「書いたモデル」の欄には、WanderersStacks の `writer.yaml` に書いた値が入ります。GitHub の画面で `model: Claude/Sonnet5.6` の1行を書いて作ってください。無ければ「不明」になります。環境変数 `CHRONO_MODEL` があれば、そちらを優先します。モデルを変えたら、この値も変えてください。

書き込むのは WanderersStacks だけです。ChronoAthenaeum は公開なので、読むだけなら許可は要りません。

## 曜日ごとの内容と読む量

1日のトピックは7件にそろえます。1件600〜900字、1分に500字で見積もっています。

| 曜日 | 決まったテーマ | ニュース | まとめ | 読む量 |
| --- | --- | ---: | ---: | ---: |
| 月 | Rumoca、PhysicsNeMo、基盤技術 | 3 | 週 | 約14分 |
| 火 | OpenModelica、FMI・FMPy、基盤技術 | 4 | | 約13分 |
| 水 | OpenFOAM、preCICE、基盤技術 | 4 | | 約13分 |
| 木 | Rumoca、Buildings・IBPSA、基盤技術 | 4 | | 約13分 |
| 金 | EnergyPlus、SU2、基盤技術 | 4 | | 約13分 |
| 土 | FEniCSx、Elmer FEM、基盤技術（動くスライド付き） | 3 | | 約13分 |
| 日 | ParaView、Gmsh、基盤技術（動くスライド付き） | 3 | 採点（夜） | 約14分 |

毎月1日は、月のまとめが入る分、ニュースを1件減らします。
