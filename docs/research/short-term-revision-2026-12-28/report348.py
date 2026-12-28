"""Rebuild all numeric tables directly from the study, earnings audit and ledger."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def get(name):
    return json.loads((P / (name + ".json")).read_text())


def pct(x):
    return "—" if x is None or pd.isna(x) else f"{x * 100:+.3f}".replace("-", "−")


def cash(x):
    return f"{x:+,.0f}".replace("-", "−")


def row(*x):
    return "|" + "|".join(str(i) for i in x) + "|"


def table(title, rows):
    heads = title.split()
    assert all(len(r) == len(heads) for r in rows)
    return (
        row(*heads)
        + "\n"
        + row("---", *["---:"] * (len(heads) - 1))
        + "\n"
        + "\n".join(row(*r) for r in rows)
    )


def render():
    results = get("results")
    tests = results["tests"]
    viewer = get("display")
    er = get("earnings")
    tables = {}
    keys = ["U", "US", "UW", "UV", "D", "DS", "DW", "DV"]

    def bygroup(name, title, fn):
        tables[name] = table(
            "组 " + title, [[k, *fn(tests[k], viewer[k])] for k in keys]
        )

    bygroup(
        "timing",
        "信号数 匹配数 信号日 首日跳空 首日盘中 首日涨跌 买前跳空 十日毛均 十日净均",
        lambda r, v: [
            r["n"],
            r["matched"],
            r["dates"],
            *[
                pct(v["stats"]["全部"][k])
                for k in ["gap", "intraday", "ret", "overnight", "gross", "net"]
            ],
        ],
    )
    bygroup(
        "compare",
        "行业 规模动量 当日量价 最低t Holm校正p 近邻数 同费近邻差 观察",
        lambda r, v: [
            *[pct(r[k]["mean"]) for k in ["industry", "style", "tape"]],
            f"{min(r[k]['t_hac'] or 0 for k in ['style', 'industry', 'tape']):.2f}",
            f"{r['holm']:.4f}",
            r["audit"]["peers"]["n"],
            pct(r["audit"]["peers"]["mean"]),
            "是" if r["watch"] else "否",
        ],
    )
    bygroup(
        "stress",
        "最密一天 买不进 等待后估值 按笔均值 去最佳一天 去最佳十天 晚一天 双滑点 2021年起",
        lambda r, v: [
            r["checks"]["maxDay"],
            r["checks"]["blocked"],
            r["checks"]["stuck"],
            pct(r["checks"]["eventAvg"]),
            pct(r["checks"]["drop1"]),
            pct(r["checks"]["drop10"]),
            pct(r["late"]),
            pct(r["audit"]["tape"]["stress"]),
            pct(v["stats"].get("2021 年起", {}).get("net")),
        ],
    )
    bygroup(
        "account",
        "成交 盈亏 晚一天 双滑点 平均仓位 最大回撤 剔除前十笔盈利",
        lambda r, v: [
            v["full"],
            cash(v["profit"]),
            cash(v["delay"]),
            cash(r["double"]["nav"] - 1e6),
            pct(r["account"]["mean_exposure"]),
            pct(r["account"]["maxdd"]),
            cash(v["profit"] - r["account"]["top10_profit"]),
        ],
    )
    tables["earnings"] = table(
        "修正 年度标题 可核对 落旧区间 落新区间 距新区间更近 沿修正方向突破旧区间 计划卖出日及以前已披露",
        [
            [
                label,
                *[
                    er[k][col]
                    for col in [
                        "n",
                        "used",
                        "oldInside",
                        "newInside",
                        "closer",
                        "beyond",
                        "releasedWithinTen",
                    ]
                ],
            ]
            for k, label in [("up", "上调"), ("down", "下调"), ("combined", "合计")]
        ],
    )
    tables["pair"] = table(
        "方向 加条件 共现日数 条件组减其余组",
        [
            [k[0], k, viewer[k]["paired"]["days"], pct(viewer[k]["paired"]["mean"])]
            for k in keys
            if len(k) == 2
        ],
    )
    rows = []
    events = pd.read_csv(P / "events.csv.gz").dropna(
        subset=["style", "industry", "tape"]
    )
    for y, v in sorted(results["stats"]["byYear"].items()):
        counts = [sum(v.values()), v.get("up", 0), v.get("down", 0)]
        for k in "UD":
            z = events[events[k] & events.day.str.startswith(y)]
            a = z.groupby("day").net.mean()
            counts.extend([len(a), pct(a.mean())])
        rows.append([y, *counts])
    tables["years"] = table("年份 标题 上调 下调 U匹配日 U净均 D匹配日 D净均", rows)
    content = (P / "report.tpl").read_text()
    for k, v in tables.items():
        assert content.count("__" + k + "__") == 1
        content = content.replace("__" + k + "__", v)
    (P / "RESULTS.md").write_text(content)


if __name__ == "__main__":
    render()
