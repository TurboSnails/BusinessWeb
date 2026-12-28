"""Generate the offline interactive ledger and result tables."""

import json

from ipo362 import HERE, LABELS, read


def table(header, rows):
    def line(items):
        return "| " + " | ".join(str(s) for s in items) + " |"

    return "\n".join(
        [line(header), line(["---"] + ["---:"] * (len(header) - 1)), *map(line, rows)]
    )


def render():
    groups = read(HERE / "results.json.gz")
    rows = read(HERE / "issues.json.gz")
    payload = {
        "groups": groups,
        "labels": LABELS,
        "rows": [
            {
                **{
                    k: r[k]
                    for k in [
                        "code",
                        "board",
                        "sub",
                        "pay",
                        "listed",
                        "name",
                        "face",
                        "price",
                        "op",
                        "profit",
                        "rate",
                        "width",
                        "expected",
                    ]
                },
                "net": {"open": r["net"]["open"]},
            }
            for r in rows
        ],
    }
    viewer = (
        (HERE / "viewer.tpl")
        .read_text()
        .replace(
            "__DATA__",
            json.dumps(
                payload, separators=(",", ":"), ensure_ascii=False, allow_nan=False
            ).replace("</", "<\\/"),
        )
    )
    note = (HERE / "report.tpl").read_text()
    annual = []
    summary = []
    checks = []
    awards = []
    stress = []
    for k, g in groups.items():
        name = LABELS[k].replace("每签不超过一万元", "限额")
        for period, a in [("全期", g), ("2022 起", g["since"]), *g["years"].items()]:
            annual.append(
                [
                    name + " " + period,
                    a["n"],
                    f"{a['net']['open']:,.2f}",
                    f"{a['mean']:.2f}",
                    f"{a['zero']:.2%}",
                    f"{a['lossFree']:.2%}",
                    f"{a['loss']:.2%}",
                    f"{a['tail'][1]:,.2f}",
                ]
            )
        summary.append(
            [
                name,
                g["n"],
                f"{g['lots']:.3f}",
                f"{g['mean']:.2f}",
                f"{g['loss']:.2%}",
                f"{g['extra']:.2%}",
                "、".join(g["failed"]) or "仅观察",
            ]
        )
        checks.append(
            [
                name,
                len(g["months"]),
                f"{g['t']:.2f}",
                f"{g['holm']:.7f}",
                f"{g['late']:,.2f}",
                f"{g['trim']:,.2f}",
                f"{g['peak95']:,.0f}",
            ]
        )
        awards.append(
            [
                name,
                f"{g['equal']:,.2f}",
                f"{g['weighted']:,.2f}",
                f"{g['lossShare']:.2%}",
                *(f"{x:,.0f}" for x in g["tail"]),
            ]
        )
        stress.append(
            [
                name,
                *[
                    f"{g['net'][m]:,.2f}"
                    for m in ["open", "close", "low", "local", "double", "free"]
                ],
            ]
        )
    note = note.replace(
        "__MAIN__",
        table(
            [
                "申购范围",
                "次数",
                "期望签数",
                "每次期望",
                "模拟净亏",
                "一万不足",
                "未通过项或结论",
            ],
            summary,
        ),
    )
    note = note.replace(
        "__TEST__",
        table(
            ["申购范围", "月数", "月 t", "Holm p", "2022 起", "去前三", "峰值 P95"],
            checks,
        ),
    )
    note = note.replace(
        "__AWARD__",
        table(
            [
                "申购范围",
                "等权一签",
                "加权一签",
                "亏损签占比",
                "一户 P5",
                "中位数",
                "P95",
            ],
            awards,
        ),
    )
    note = note.replace(
        "__STRESS__",
        table(
            ["申购范围", "首开", "收盘", "最低", "本地首开", "双倍卖费", "不计时间"],
            stress,
        ),
    )
    note = note.replace(
        "__YEAR__",
        table(
            [
                "申购期",
                "次数",
                "合计期望",
                "每次期望",
                "未中",
                "不计时间净亏",
                "计时间净亏",
                "模拟中位数",
            ],
            annual,
        ),
    )
    sources = []
    for r in read(HERE / "extra.json.gz"):
        docs = r["docs"]
        sources.append(
            [
                r["SECURITY_CODE"] + " " + r["SECURITY_NAME"],
                r["APPLY_DATE"],
                *[
                    f"[{key}](https://static.cninfo.com.cn/{docs[key]['path']})"
                    for key in ("上市发行公告", "中签率公告", "中签结果公告")
                ],
            ]
        )
    note = note.replace(
        "__MORE__", table(["股票", "申购日", "申购上限", "有效配号", "摇号"], sources)
    )
    return note, viewer


if __name__ == "__main__":
    note, viewer = render()
    (HERE / "RESULTS.md").write_text(note)
    (HERE / "viewer.html").write_text(viewer)
