import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
LABELS = dict(A="和解或调解", B="撤诉", C="其他判决", D="二审或终审")


def render():
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str}).dropna(
        subset=["industry", "style", "tape"]
    )
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    examples = []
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
        data[k] = dict(
            daily=[
                [day, *[v if pd.notna(v) else None for v in row]]
                for day, row in zip(d.index, d.values.tolist())
            ],
            profit=a["net_profit"],
            buys=a["counts"]["buys"],
            best=b["checks"]["bestOrder"],
            exBest=b["checks"]["exBest"],
        )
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
                    dict(
                        code=r.code,
                        title=r.title,
                        net=r.net,
                        v=r.V,
                        date=r.date,
                        path=r.path,
                        buy=r.buy,
                        status=r.status,
                    )
                )
                if (
                    r.code == "601177"
                    and r.title == "关于诉讼进展暨收到《民事调解书》的公告"
                ):
                    examples.append(
                        [
                            f"[{r.date}](https://static.cninfo.com.cn/{r.path})",
                            r.day,
                            r.buy,
                            f"{r.net:+.3%}",
                        ]
                    )
    assert len(examples) == 3
    text = (HERE / "report.tpl").read_text()
    for marker, table in [
        ("EXAMPLES", examples),
        ("ROWS", rows),
        ("ACCOUNTS", accounts),
    ]:
        text = text.replace(
            "__" + marker + "__", "\n".join("|" + "|".join(row) + "|" for row in table)
        )
    payload = json.dumps(
        dict(all=data, events=details),
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    ).replace("<", "\\u003c")
    return text, (HERE / "viewer.tpl").read_text().replace("__ROWS__", payload)


if __name__ == "__main__":
    for name, body in zip(("RESULTS.md", "viewer.html"), render()):
        (HERE / name).write_text(body)
