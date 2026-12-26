"""Create all numeric tables directly from saved results."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def pct(x):
    return f"{100 * x:.3f}"


def table(label, rows):
    return "\n".join(
        [
            "|" + label + "|",
            "|---|" + "---:|" * label.count("|"),
            *["|" + "|".join(map(str, row)) + "|" for row in rows],
        ]
    )


def render():
    d = json.loads((HERE / "results.json").read_text())
    aux = json.loads((HERE / "range.json").read_text())
    a, b, c, e = [], [], [], []
    for k, v in d["tests"].items():
        r = v["random"]
        a.append(
            [
                k,
                v["selected"],
                v["filled"],
                v["selectable"],
                *[pct(v[f]) for f in ("net", "all_net", "random_net", "mean")],
                f"{r['t_hac']:.2f}",
                f"{v['all']['t_hac']:.2f}",
                v["holm"],
            ]
        )
        b.append(
            [
                k,
                *[
                    pct(r["checks"][f])
                    for f in ("early", "late", "splitA", "splitB", "double", "trim")
                ],
                pct(aux[k]["valid_only"]),
            ]
        )
        c.append(
            [
                k,
                v["selected"],
                int(v["shuffle_counts"][1]),
                *[int(aux[k][f]["counts"][1]) for f in ("near", "exact")],
                f"{v['shuffle_ge']:.1%}",
                *[f"{aux[k][f]['ge']:.1%}" for f in ("near", "exact")],
            ]
        )
    for k, v in d["accounts"].items():
        e.append(
            [
                k,
                v["counts"]["bought"],
                f"{v['nav'] - 1e6:,.0f}",
                pct(v["cagr"]),
                pct(v["dd"]),
                pct(v["mean_position"]),
                v["open"],
            ]
        )
    text = (HERE / "report.template").read_text()
    for key, label, rows in [
        (
            "main",
            "组别|命中|成交|有选择日|净均 %|全买 %|随机 %|比随机多赚的百分点|对随机 t|对全买 t|Holm p",
            a,
        ),
        (
            "stress",
            "组别|2022 年前|2022 年起|代码组一|代码组二|滑点翻倍|去十日|只留有效",
            b,
        ),
        (
            "shuffle",
            "组别|实际命中数|全换中位|近幅中位|同幅中位|全换不差|近幅不差|同幅不差",
            c,
        ),
        ("cash", "组别|成交笔数|累计盈利（元）|年化 %|最大回撤 %|平均仓位 %|未平仓", e),
    ]:
        text = text.replace("@" + key + "@", table(label, rows))
    return text


if __name__ == "__main__":
    (HERE / "RESULTS.md").write_text(render())
