"""Render numeric tables and the standalone explorer from the audited results."""

import json

from capture347 import HERE, SYMS


def fmt(v):
    return f"{v:+.2f}".replace("-", "−")


def bp(v):
    return fmt(v * 10000)


def pct(v):
    return fmt(v * 100) + "%"


def table(title, rows):
    return (
        "|基金|"
        + title
        + "|\n|---|"
        + "---:|" * (title.count("|") + 1)
        + "\n"
        + "\n".join("|" + s + "|" + "|".join(rows[s]) + "|" for s in SYMS)
    )


res = json.loads((HERE / "results.json").read_text())
tests = res["tests"]
audit = json.loads((HERE / "audit.json").read_text())
parts = {k: r["parts"] for k, r in tests.items()}
accounts = {k: r["account"] for k, r in tests.items()}
allrows = {k: p["all"] for k, p in parts.items()}


def row(r, keys):
    return [bp(r[k]) for k in keys.split()]


tables = {
    "primary": table(
        "到期周毛均|扣费后|前周毛均|后周毛均|主差|HAC t|校正 p",
        {
            k: row(v, "gross net prior later diff")
            + [fmt(tests[k]["t"]), f"{tests[k]['holm']:.4f}"]
            for k, v in allrows.items()
        },
    ),
    "split": table(
        "2014 年前|2014 年起|2020 年起|非季末月|季末月|三个整周|去最佳十个月",
        {
            k: [
                bp(v[key]["diff"])
                for key in [
                    "early",
                    "post",
                    "modern",
                    "regular",
                    "quarter",
                    "full",
                    "trim",
                ]
            ]
            for k, v in parts.items()
        },
    ),
    "stress": table(
        "同费|等长|双成本|延至开盘|剔除 2020|复权收盘",
        {
            k: row(v, "same matched double late") + row(audit[k], "no2020 adjusted")
            for k, v in allrows.items()
        },
    ),
    "paper": table(
        "2002–2010|2011–2013|2014 年起|全期",
        {
            k: [bp(d["target"] - d["other"]) for d in v["bridge"].values()]
            for k, v in audit.items()
        },
    ),
    "earn": table(
        "胜率|最差一周|累计|年化|最大回撤|整股笔数|整股期末美元|整股最大回撤",
        {
            k: [
                pct(tests[k]["win"])[1:],
                pct(tests[k]["worst"]),
                pct(v["fraction"] - 1),
                pct(v["annual"]),
                pct(v["maxDD"]),
                str(v["trades"]),
                f"{v['end']:,.2f}",
                pct(v["dd"]),
            ]
            for k, v in accounts.items()
        },
    ),
    "forensic": table(
        "全做累计|仅跳过 2020 年 3 月|按限价筛掉相同月份|整股限价累计|超价月份",
        {
            k: [
                pct(accounts[k]["fraction"] - 1),
                pct(v["onlyMarchOut"]),
                pct(v["sameFillsReturn"]),
                pct(v["balance"] / 1e5 - 1),
                "、".join(z["month"] for z in v["skip"]),
            ]
            for k, v in audit.items()
        },
    ),
    "cash": table(
        "首个开盘缺口|该开盘至卖出|含除息的月份|忽略分配净均|含息净均",
        {
            k: row(v, "prevGap week")
            + [str(parts[k]["ex"]["n"])]
            + row(v, "priceOnly net")
            for k, v in allrows.items()
        },
    ),
}
tpl = (HERE / "report.tpl").read_text()
for k, t in tables.items():
    assert tpl.count("__" + k + "__") == 1
    tpl = tpl.replace("__" + k + "__", t)
(HERE / "RESULTS.md").write_text(tpl)
data = {s: {"stats": parts[s], "book": accounts[s], "audit": audit[s]} for s in SYMS}
(HERE / "viewer.html").write_text(
    (HERE / "viewer.tpl")
    .read_text()
    .replace("__DATA__", json.dumps(data, separators=(",", ":"), allow_nan=False))
)
