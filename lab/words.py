# /// script
# requires-python = ">=3.12"
# dependencies = ["marimo", "altair"]
# ///
"""よく出る言葉の分析。

このノートブックは公開の親リポジトリに置くので、集めた文章も実行結果も入れない。
データは、表示しているサイトの /data/words.json から、開いたときに読む。
書き出しは `npm run lab`（marimo が要る）。
"""

import marimo

app = marimo.App(width="full", app_title="よく出る言葉")


@app.cell(hide_code=True)
def _():
    import json
    import math
    import sys
    from collections import Counter

    import altair as alt
    import marimo as mo

    return Counter, alt, json, math, mo, sys


@app.cell(hide_code=True)
async def _(json, mo, sys):
    # 手元で `marimo edit lab/words.py` を使うときは、npm run serve で開いたサイトから読む。
    if sys.platform == "emscripten":
        import js

        _res = await js.fetch(f"{js.self.location.origin}/data/words.json")
        _data = json.loads(await _res.text())
    else:
        import os
        import urllib.request

        _base = os.environ.get("CHRONO_URL", "http://localhost:4327")
        with urllib.request.urlopen(f"{_base}/data/words.json") as _f:
            _data = json.load(_f)
    topics, axes = _data["topics"], {a["label"]: a["id"] for a in _data["axes"]}
    mo.stop(not topics, mo.md("まだトピックがありません。"))
    return axes, topics


@app.cell(hide_code=True)
def _(axes, mo, topics):
    _dates = sorted({t["date"] for t in topics})
    fields = mo.ui.multiselect(sorted({t["field"] for t in topics}), label="分野")
    countries = mo.ui.multiselect(sorted({c for t in topics for c in t["countries"]}), label="国")
    start = mo.ui.dropdown(_dates, value=_dates[0], label="いつから")
    end = mo.ui.dropdown(_dates, value=_dates[-1], label="いつまで")
    axis = mo.ui.dropdown(axes, value=next(iter(axes)), label="☆の軸")
    stars = mo.ui.dropdown({"すべて": 0, "☆3以上": 3, "☆4以上": 4, "☆5": 5}, value="すべて", label="自分の☆")
    how = mo.ui.dropdown({"出てくるトピックの数": "topics", "出てくる回数": "count"}, value="出てくるトピックの数", label="数え方")
    past = mo.ui.checkbox(label="過去の出来事も含める")
    top = mo.ui.slider(10, 50, step=5, value=20, label="上位", show_value=True)
    mo.hstack([fields, countries, start, end, axis, stars, how, top, past], wrap=True, justify="start", gap=1)
    return axis, countries, end, fields, how, past, stars, start, top


@app.cell(hide_code=True)
def _(axis, countries, end, fields, mo, past, stars, start, topics):
    picked = [
        {**t, "☆": t["stars"].get(axis.value, 0)}
        for t in topics
        if (past.value or not t["lookback"])
        and (not fields.value or t["field"] in fields.value)
        and (not countries.value or set(countries.value) & set(t["countries"]))
        and start.value <= t["date"] <= end.value
        and t["stars"].get(axis.value, 0) >= stars.value
    ]
    mo.stop(not picked, mo.md("条件に合うトピックがありません。絞り込みをゆるめてください。"))
    return (picked,)


@app.cell(hide_code=True)
def _(Counter, how, picked, top):
    _n = Counter()
    for _t in picked:
        for _w, _c in _t["words"]:
            _n[_w] += _c if how.value == "count" else 1
    ranking = [{"言葉": w, "数": n} for w, n in _n.most_common(top.value)]
    return (ranking,)


@app.cell(hide_code=True)
def _(alt, how, mo, picked, ranking):
    _unit = "回" if how.value == "count" else "件"
    chart = mo.ui.altair_chart(
        alt.Chart(alt.Data(values=ranking))
        .mark_bar(cornerRadiusEnd=4, height={"band": 0.7}, color="#557aa3")
        .encode(
            y=alt.Y("言葉:N", sort="-x", title=None, axis=alt.Axis(labelLimit=220, labelFontSize=13, ticks=False, domain=False)),
            x=alt.X("数:Q", title=f"数（{_unit}）", axis=alt.Axis(tickMinStep=1, format="d", grid=True, gridColor="#d8dee9")),
            tooltip=[alt.Tooltip("言葉:N"), alt.Tooltip("数:Q")],
        )
        .properties(width="container", height=alt.Step(24)),
        chart_selection=False,
        legend_selection=False,
    )
    mo.vstack([mo.md(f"## 多い言葉\n\n{len(picked)}件のトピックから数えました。"), chart])
    return


@app.cell(hide_code=True)
def _(mo, ranking):
    word = mo.ui.dropdown([r["言葉"] for r in ranking], value=ranking[0]["言葉"], label="言葉を選ぶ", searchable=True)
    mo.vstack([mo.md("## 一緒に出てくる言葉"), word])
    return (word,)


@app.cell(hide_code=True)
def _(Counter, math, mo, picked, word):
    # 同じトピックに出る言葉を、偶然の重なりより多い順に並べる（対数尤度比）。
    def _score(both, a, b, n):
        def _term(k, e):
            return k * math.log(k / e) if k else 0.0

        _cells = [(both, a * b / n), (a - both, a * (n - b) / n), (b - both, (n - a) * b / n), (n - a - b + both, (n - a) * (n - b) / n)]
        return 2 * sum(_term(k, e) for k, e in _cells if e)

    _sets = [{w for w, _ in t["words"]} for t in picked]
    _df = Counter(w for s in _sets for w in s)
    _with = Counter(w for s in _sets if word.value in s for w in s)
    _near = sorted(
        ((w, k, _score(k, _df[word.value], _df[w], len(_sets))) for w, k in _with.items() if w != word.value),
        key=lambda x: (-x[2], -x[1], x[0]),
    )[:20]
    _titles = [{"日付": t["date"], "分野": t["field"], "トピック": t["title"], "☆": t["☆"] or None} for t, s in zip(picked, _sets) if word.value in s]
    mo.hstack(
        [
            mo.ui.table([{"言葉": w, "同じトピックの数": k} for w, k, _ in _near], selection=None, label="関わりの強い順", page_size=10),
            mo.ui.table(_titles, selection=None, label=f"「{word.value}」が出るトピック", page_size=10),
        ],
        widths=[1, 2],
        wrap=True,
        align="start",
    )
    return


@app.cell(hide_code=True)
def _(mo, picked):
    # 好みの傾向: ☆4以上と☆2以下で、出てくる割合の差が大きい言葉。
    _hi = [t for t in picked if t["☆"] >= 4]
    _lo = [t for t in picked if 1 <= t["☆"] <= 2]
    if len(_hi) >= 5 and len(_lo) >= 5:

        def _share(group, w):
            return sum(any(x == w for x, _ in t["words"]) for t in group) / len(group)

        _words = {w for t in _hi + _lo for w, _ in t["words"]}
        _diff = sorted(((w, _share(_hi, w) - _share(_lo, w)) for w in _words), key=lambda x: -abs(x[1]))[:20]
        _view = mo.ui.table([{"言葉": w, "☆4以上に多い": f"{d:+.0%}"} for w, d in _diff], selection=None)
    else:
        _view = mo.md(f"☆4以上と☆2以下が5件ずつたまると、好みに関わる言葉を出します。いまは {len(_hi)}件 と {len(_lo)}件 です。")
    mo.vstack([mo.md("## 高く採点したものに多い言葉"), _view])
    return


if __name__ == "__main__":
    app.run()
