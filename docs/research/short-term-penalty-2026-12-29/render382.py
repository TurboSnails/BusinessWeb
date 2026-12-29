import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
LABELS = {"A": "正式决定", "B": "事先告知"}


def history(e):
    rows = []
    for linked, g in e[e.A].groupby("linked"):
        d = g.groupby("day")[["net", "industry"]].mean()
        rows.append(
            [
                "匹配到" if linked else "未匹配到",
                f"{len(g)} / {len(d)}",
                f"{d.net.mean():+.3%}",
                f"{d.net.median():+.3%}",
                f"{100 * d.industry.mean():+.3f}",
            ]
        )
    return rows


def render():
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str}).dropna(
        subset=["industry", "style", "tape"]
    )
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    docs = {x["id"]: x for x in json.loads((HERE / "docs.json").read_text())}
    rows = []
    accounts = []
    data = {}
    details = {}
    for k, b in tests.items():
        title = LABELS[k[0]] + (" + V" if k.endswith("V") else "")
        g = e[e[k]]
        d = g.groupby("day")[
            ["net", "industry", "style", "tape", "ret", "overnight", "gross"]
        ].mean()
        a = b["account"]
        assert len(d) == b["dates"] and abs(d.net.mean() - b["net"]) < 1e-12
        data[k] = {
            "daily": [
                [day, *[v if pd.notna(v) else None for v in row]]
                for day, row in zip(d.index, d.values.tolist())
            ],
            "profit": a["net_profit"],
            "buys": a["counts"]["buys"],
            "best": b["checks"]["bestOrder"],
            "exBest": b["checks"]["exBest"],
        }
        rows.append(
            [
                title,
                f"{len(g)} / {len(d)}",
                f"{b['gross']:+.3%}",
                f"{b['net']:+.3%}",
                *[
                    f"{100 * b[col]['mean']:+.3f}"
                    for col in ["style", "industry", "tape"]
                ],
                f"{b['checks']['drop5']:+.3%}",
            ]
        )
        accounts.append(
            [
                title,
                str(a["counts"]["buys"]),
                f"{a['net_profit']:+,.0f}",
                f"{a['maxdd']:.2%}",
                f"{b['checks']['exBest']:+,.0f}",
                *[
                    f"{b[scenario]['nav'] - 1e6:+,.0f}"
                    for scenario in ("delay", "double")
                ],
            ]
        )
        if k in LABELS:
            details[k] = {}
            for r in g.itertuples():
                details[k].setdefault(r.day, []).append(
                    {
                        "code": r.code,
                        "title": r.title,
                        "net": r.net,
                        "v": r.V,
                        "date": r.date,
                        "prior": r.prior if r.linked else None,
                        "csrc": docs[str(r.id)].get("mentionsCSRC"),
                        "path": r.path,
                        "buy": r.buy,
                        "status": r.status,
                    }
                )
    text = (HERE / "report.tpl").read_text()
    for marker, table in [
        ("HISTORY", history(e)),
        ("ROWS", rows),
        ("ACCOUNTS", accounts),
    ]:
        text = text.replace(
            "__" + marker + "__", "\n".join("|" + "|".join(row) + "|" for row in table)
        )
    payload = json.dumps(
        {"all": data, "events": details},
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    ).replace("<", "\\u003c")
    return text, (HERE / "viewer.tpl").read_text().replace("__ROWS__", payload)


if __name__ == "__main__":
    for name, body in zip(("RESULTS.md", "viewer.html"), render()):
        (HERE / name).write_text(body)
