"""Render compact diagnostics and an offline account explorer."""

import json

from audit250 import read
from run250 import HERE


def bp(a):
    return f"{10000 * a:+.2f}"


def main():
    d = json.loads((HERE / "diagnostics.json").read_text())
    r = json.loads((HERE / "results.json").read_text())
    data = read("audit.json.gz")
    books = read("accounts.json.gz")
    rows = [
        "# L-250｜分组、匹配和压力核验",
        "",
        "IO 对应 510300，HO 对应 510050。H、L 表示看跌看涨成交比高于或低于过去 20 日中位数，U、D 表示持仓比上升或下降。收益与差值单位均为基点，100 基点为 1%。",
    ]

    def start(title, names):
        rows.extend(
            [
                "",
                "## " + title,
                "",
                "|" + names + "|",
                "|---" + "|---:" * names.count("|") + "|",
            ]
        )

    def line(*args):
        rows.append("|" + "|".join(map(str, args)) + "|")

    start(
        "两日交易",
        "组别|信号|成交|毛均|净均|净中位|净胜率|最差|双费净均|延迟净均|让价净均|Holm p",
    )
    for k, x in r.items():
        line(
            k,
            x["signals"],
            x["accounts"]["base"]["filled"],
            bp(x["gross"]),
            bp(x["net"]),
            bp(x["median"]),
            f"{x['win']:.1%}",
            *[bp(x[j]) for j in ("worst", "double", "delay", "tick")],
            x["holm"],
        )
    start(
        "净收益减对照毛收益",
        "组别|对照|主差|95% 区间|t|单侧 p|同费差|前段|后段|去十个最佳|双费|延迟|让价",
    )
    for k, x in r.items():
        for a in "AB":
            t = x[a]
            line(
                k,
                a,
                bp(t["diff"]),
                " 至 ".join(map(bp, t["ci"])),
                f"{t['t']:.2f}",
                f"{t['p']:.5f}",
                *[
                    bp(t[j])
                    for j in (
                        "same",
                        "early",
                        "late",
                        "trim",
                        "double",
                        "delay",
                        "tick",
                    )
                ],
            )
    rows.extend(
        [
            "",
            "A 改变持仓方向，B 改变成交比高低。各对照均等权五天，全部配对成功。IO 前段截至 2023 年末，HO 截至 2024 年末。区间按中心化影响序列的循环块重抽分位数反推，未经多重校正。",
        ]
    )
    start("十万元账户", "组别|利润（元）|最大回撤|双费利润|延迟利润|让价利润")
    for k, x in r.items():
        a = x["accounts"]
        line(
            k,
            round(a["base"]["profit"]),
            f"{a['base']['dd']:.2%}",
            *[round(a[j]["profit"]) for j in ("double", "delay", "tick")],
        )
    start(
        "事后分解",
        "组别|首日日内|隔夜含息|次日日内|去最差十日毛均|共同期数|同组次数|共同期毛均|同期另一只毛均",
    )
    for k, x in d.items():
        line(
            k,
            *map(bp, x["pieces"]),
            bp(x["trim_loss"]),
            x["overlap"],
            x["agree"],
            bp(x["own"]),
            bp(x["other"]),
        )
    rows.extend(
        [
            "",
            "三段和为原两日毛均。共同期按行内品种信号选择，仅要求另一品种当日有信号。最后两列使用全部共同期。",
        ]
    )
    start(
        "分年收益，每格为次数、毛均、净均",
        "组别|" + "|".join(map(str, range(2020, 2027))),
    )
    for k, x in d.items():
        cells = [
            f"{t['n']} / {bp(t['gross'])} / {bp(t['net'])}" for t in x["year"].values()
        ]
        line(k, *(["—"] * (7 - len(cells)) + cells))
    start(
        "对照重复与匹配偏差",
        "组别|对照|不同日|有效日数|最大权重|当日收益|五日收益|20 日波动",
    )
    for k, x in d.items():
        for a in "AB":
            t = x[a]
            line(
                k,
                a,
                r[k][a]["unique"],
                f"{t['effective']:.1f}",
                f"{t['max']:.2%}",
                *[f"{v:+.3f}" for v in t["diffs"]],
            )
    rows.extend(
        [
            "",
            "有效日数为对照日归一化权重平方和的倒数。末三项为信号组均值减对照均值，再除所有合格日的总体标准差。",
        ]
    )
    (HERE / "TABLES.md").write_text("\n".join(rows) + "\n")
    days = [b["d"] for b in data["IO"]["bars"]]
    assert days == [b["d"] for b in data["HO"]["bars"]]
    graph = {}
    for k, v in books.items():
        ev = data[k[:2]]["events"]
        ids = [int(i) for i, e in ev.items() if e["group"] == k[2:]]
        start = int(next(iter(ev)))
        graph[k] = {
            "start": start,
            "events": [
                [
                    i,
                    *[
                        round(ev[str(i)][f], 7)
                        for f in [
                            "v",
                            "base",
                            "p",
                            "prev",
                            "net",
                            "double",
                            "delay",
                            "tick",
                        ]
                    ],
                ]
                for i in ids
            ],
            "paths": {
                a: [round(t, 2) for t in w["equity"][start:]] for a, w in v.items()
            },
        }
    txt = json.dumps([days, graph, r], separators=(",", ":"))
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("__DATA__", txt)
    )


if __name__ == "__main__":
    main()
