"""Generate audit tables and a standalone scatterplot with per-event inspection."""

import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
LABEL = {
    "MF": "月末买欠配",
    "MR": "月初买原超配",
    "QF": "季末买欠配",
    "QR": "季初买原超配",
}


def bp(x):
    return f"{x * 10000:+.2f}"


def pct(x):
    return f"{x * 100:.2f}%"


def table(header, rows):
    return (
        "|"
        + header
        + "|\n|---|"
        + "---:|" * header.count("|")
        + "\n"
        + "\n".join("|" + "|".join(map(str, row)) + "|" for row in rows)
    )


def main():
    data = json.loads((HERE / "results.json").read_text())
    extra = json.loads((HERE / "explain.json").read_text())
    parts = [
        "# L-249｜股债再平衡逐项核查",
        "除账户与特别标注外，单位为基点，100 基点为 1%。主收益每边扣 5 基点，现金零息，未成记零。各窗口从第一天开盘到第二天收盘。",
    ]
    parts.append(
        table(
            "规则|期数|毛均|净均|中位数|胜率|最差|双费净均|延迟净均|Holm p",
            [
                [
                    k + " " + LABEL[k],
                    r["n"],
                    *[bp(r[j]) for j in ["gross", "net", "median"]],
                    pct(r["win"]),
                    *[bp(r[j]) for j in ["worst", "double", "delay"]],
                    f"{r['holm']:.4f}",
                ]
                for k, r in data.items()
            ],
        )
    )
    parts.extend(
        [
            "## 三项基准",
            "A 为同期 60% SPY 和 40% IEF 组合。B 选相反的资产。C 把整套时点提前五个计划交易日，再计算当时的权重和应买资产。主差均为策略净收益减对照毛收益。同费列将对照也扣每边 5 基点。双费与延迟各自独立，延迟对照同步，删除十期按各列原差值从高到低。",
        ]
    )
    pairs = [(k, g, r[g]) for k, r in data.items() for g in "ABC"]
    parts.append(
        table(
            "规则|对照|主差|95% 区间|t|单侧 p|同费差|双费差|延迟差|去十期",
            [
                [
                    k,
                    g,
                    bp(a["diff"]),
                    " 至 ".join(map(bp, a["ci"])),
                    f"{a['t']:.2f}",
                    f"{a['p']:.4f}",
                    *[bp(a[j]) for j in ["same", "double", "delay", "trim"]],
                ]
                for k, g, a in pairs
            ],
        )
    )
    parts.append(
        "月组按 HAC 6 阶，季组 2 阶。连续 7 个月或 3 季循环块重抽 19,999 次。区间未经多重校正。用中心化单侧 p，在每条规则内先取三项最大，再对四条做 Holm 校正。"
    )
    parts.append(
        table(
            "规则|对照|2015 年前|2015 年起|2025 年 4 月起|买 SPY 时|买 IEF 时|飓风整月记零|飓风月缺信号|缺信号且延迟",
            [
                [
                    k,
                    g,
                    *[
                        bp(a[j])
                        for j in [
                            "early",
                            "later",
                            "published",
                            "SPY",
                            "IEF",
                            "skip_oct",
                            "no_signal",
                            "no_signal_late",
                        ]
                    ],
                ]
                for k, g, a in pairs
            ],
        )
    )
    parts.append(
        "2025 年 4 月起只含 19 个月和 6 季，按信号所属期计算。不是独立样本。飓风处置仅影响月组，末列应与上表延迟差比较。"
    )
    parts.append("## 账户和流动性")
    parts.append(
        table(
            "规则|执行|成交数|累计利润，美元|年化|最大收盘回撤|全日成交量最高占比",
            [
                [
                    k,
                    label,
                    a["n"],
                    f"{a['profit']:+,.2f}",
                    pct(a["cagr"]),
                    pct(a["dd"]),
                    pct(a["max_share"]),
                ]
                for k, r in data.items()
                for name, label in [
                    ("main", "原始"),
                    ("double", "双费"),
                    ("late", "延迟"),
                ]
                for a in [r[name + "_book"]]
            ],
        )
    )
    parts.append(
        "统一按 2002-08-30 至 2026-11-27 十万美元滚动账户计算，含未持仓日期，按除息日计应收。占比以买入和卖出两端较高值计，竞价可用量可能更小。"
    )
    parts.extend(
        [
            "## 选方向贡献",
            "本表仅看成交期。平均权重采用全样本实际选择股票的频率，仅作事后解释。比例项和择时项合计为相对 60/40 毛收益的差。两列固定资产均按双方同费比较。平移名次为原选择序列在全部循环位移中的择时项降序名次。相关系数比较偏离幅度与所选减反向的毛差。",
        ]
    )
    parts.append(
        table(
            "规则|股票频率|比例项|择时项|毛差|减固定股票|减固定债券|平移名次|秩相关|订单占量逾 1% 的期数",
            [
                [
                    k,
                    pct(r["stock_share"]),
                    *[
                        bp(r[j])
                        for j in ["tilt", "timing", "total", "vs_spy", "vs_ief"]
                    ],
                    str(r["rank"]) + " / " + str(r["fills"]),
                    f"{data[k]['rank_corr']:.3f}",
                    r["large"],
                ]
                for k, r in extra.items()
            ],
        )
    )
    (HERE / "TABLES.md").write_text("\n\n".join(parts) + "\n")
    with (HERE / "trades.csv").open() as stream:
        rows = [x for x in csv.DictReader(stream) if x["offset"] == x["delay"] == "0"]
    points = {
        k: [
            [
                r["period"],
                r["signal"],
                r["choice"],
                r["entry"],
                r["exit"],
                *[
                    round(float(r[j]), 10)
                    for j in ["drift", "SPY", "IEF", "gross", "net", "A", "B", "C"]
                ],
            ]
            for r in rows
            if r["rule"] == k
        ]
        for k in data
    }
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace("__DATA__", json.dumps(points, separators=(",", ":")))
    )


if __name__ == "__main__":
    main()
