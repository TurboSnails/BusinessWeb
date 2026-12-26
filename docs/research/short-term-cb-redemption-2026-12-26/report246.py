"""Assemble the report tables directly from results."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def pct(v):
    return f"{v * 100:.3f}"


def table(label, rows):
    return "\n".join(
        [
            "|" + label + "|",
            "|---|" + "---:|" * label.count("|"),
            *["|" + "|".join(map(str, row)) + "|" for row in rows],
        ]
    )


def render():
    data = json.loads((HERE / "results.json").read_text())
    check = json.loads((HERE / "audit.json").read_text())
    a, b, c, d, e = [], [], [], [], []
    for k, z in data["tests"].items():
        u, v = z["X"], z["Y"]
        a.append(
            [
                k,
                z["n"],
                z["dates"],
                pct(z["gross"]),
                pct(z["net"]),
                pct(z["win"]),
                pct(u["mean"]),
                pct(v["mean"]),
                f"{u['t_hac']:.2f}",
                f"{v['t_hac']:.2f}",
                z["holm"],
            ]
        )
        b.append(
            [
                k,
                pct(z["prior"]),
                pct(z["day_return"]),
                pct(z["gap"]),
                pct(u["paid"]),
                pct(v["paid"]),
            ]
        )
        for ref, m in [("X", u), ("Y", v)]:
            c.append(
                [
                    k + " 对 " + ref,
                    *[
                        pct(m["checks"][j])
                        for j in [
                            "early",
                            "recent",
                            "split1",
                            "split2",
                            "trim",
                            "double",
                            "late",
                            "explicit",
                        ]
                    ],
                ]
            )
        acc = data["accounts"][k]
        d.append(
            [
                k,
                acc["closed"],
                acc["skips"],
                f"{acc['nav'] - 1e6:,.0f}",
                pct(acc["cagr"]),
                pct(acc["dd"]),
                pct(acc["exposure"]),
            ]
        )
    titles = pd.read_csv(HERE / "fields.csv", dtype=str).set_index("id")
    z = pd.read_csv(HERE / "roster.csv", dtype=str, keep_default_na=False)
    for buy, sell, code, money in check["trades"]:
        r = z[
            (z.code == code) & (z.type == "A") & (z.entry == buy) & (z.tag == "use")
        ].iloc[0]
        pdf = (
            titles.loc[r.id, "path"]
            if not r["update"]
            else "finalpage/2020-02-04/1207289534.PDF"
        )
        e.append(
            [
                f"[{code}](https://static.cninfo.com.cn/{pdf})",
                r.date,
                r.D,
                buy,
                sell,
                f"{money:,.0f}",
            ]
        )
    text = (HERE / "report.template").read_text()
    for tag, label, rows in [
        (
            "main",
            "规则|笔数|日期数|毛均 %|净均 %|成交净胜率 %|净减 X|净减 Y|t 对 X|t 对 Y|Holm p",
            a,
        ),
        ("price", "规则|买前五日 %|信号日 %|开盘跳空 %|双方扣费对 X|双方扣费对 Y", b),
        (
            "checks",
            "比较|2021 年前|2021 年起|代码一|代码二|去五日|双滑点|晚一天|明确日期",
            c,
        ),
        ("cash", "规则|成交|跳过|累计盈亏（元）|年化 %|最大回撤 %|平均仓位 %", d),
        ("best", "股票及原文|公告可用日|登记日|买入|卖出|净赚（元）", e),
    ]:
        assert text.count("@" + tag + "@") == 1
        text = text.replace("@" + tag + "@", table(label, rows))
    return text


if __name__ == "__main__":
    (HERE / "RESULTS.md").write_text(render())
