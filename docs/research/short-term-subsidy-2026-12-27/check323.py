"""Post-result audit. No signal or transaction rule changes."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def titles():
    # Hand-coded after inspecting the 60 PDFs in SHA order. Period = explicit
    # reporting interval for a total, possibly in addition to individual grants.
    docs = json.loads((HERE / "docs.json").read_text())
    period = {
        0,
        2,
        6,
        8,
        10,
        17,
        19,
        20,
        21,
        22,
        23,
        25,
        30,
        31,
        *range(33, 45),
        *range(46, 56),
        57,
        58,
        59,
    }
    uncertain = {25, 58}
    assert len(docs) == 60 and all(r["codeFound"] for r in docs)
    assert docs[14]["id"] == "62093049" and docs[58]["id"] == "1211404523"
    assert all(docs[i]["kind"] == "ABCD"[i // 15] for i in range(60))
    out = []
    for i, r in enumerate(docs):
        notes = {
            14: "会计处理复函，款项是前一年收到",
            25: "标题写收到，正文列累计获得和获得时间",
            55: "正文的起止年份倒置，只有累计收到的表述可用",
            58: "仅见累计获得，未确认到账",
        }
        out.append(
            {
                "id": r["id"],
                "code": r["code"],
                "kind": r["kind"],
                "url": "https://static.cninfo.com.cn/" + r["path"],
                "bodyReceipt": "unclear"
                if i in uncertain
                else "pastOnly"
                if i == 14
                else "yes",
                "intervalTotal": i in period,
                "note": notes.get(i, ""),
            }
        )
    (HERE / "review.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n"
    )
    return (
        pd.DataFrame(out)
        .groupby("kind")
        .agg(
            n=("kind", "size"),
            explicit=("bodyReceipt", lambda a: (a == "yes").sum()),
            interval=("intervalTotal", "sum"),
        )
        .to_dict("index")
    )


def main():
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
    orders = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    summary = {"pdf": titles(), "tests": {}}
    results = json.loads((HERE / "results.json").read_text())["tests"]
    for k, r in results.items():
        matched = e[e[k]].dropna(subset=["style", "industry", "tape"])
        days = matched.groupby("day").net.mean()
        clean = days.drop(days.idxmin())
        fills = orders[orders.rule == k].merge(
            e[e[k]], on=["code", "buy"], validate="one_to_one"
        )
        assert abs(fills.pnl.sum() - r["account"]["net_profit"]) < 1e-6
        summary["tests"][k] = {
            "worstDay": days.idxmin(),
            "worst": days.min(),
            "withoutWorst": clean.mean(),
            "median": days.median(),
            "above": int((days > 0).sum()),
            "equalEvents": matched.net.mean(),
            "filledEvents": fills.net.mean(),
            "weighted": (fills.paid * fills.net).sum() / fills.paid.sum(),
            "paid": fills.paid.sum(),
            "expected": (fills.paid * fills.net).sum(),
            "realized": fills.pnl.sum(),
            "accountGap": (fills.pnl - fills.paid * fills.net).sum(),
        }
    (HERE / "checks.json").write_text(
        json.dumps(summary, indent=2, allow_nan=False) + "\n"
    )
    print(summary["pdf"])
    for k in ("A", "AV"):
        print(k, summary["tests"][k])


if __name__ == "__main__":
    main()
