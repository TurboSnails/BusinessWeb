"""Explain contributions, holding delays and document wording without reranking."""

import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent


def summary(g):
    d = g.groupby("day").net.mean().sort_values()
    return {
        "n": len(g),
        "days": len(d),
        "trade": g.net.mean(),
        "daily": d.mean(),
        "drop2": d.iloc[:-2].mean(),
        "drop10": d.iloc[:-10].mean(),
        "best2": d.tail(2).to_dict(),
    }


def breakdown(e, s):
    out = summary(e)
    for name, flag in [
        ("july", e.day.str.startswith("2015-07")),
        ("notNamed", e.kind.str.endswith("N")),
        ("issue", e.issue.eq(True)),
        ("transfer", e.transfer.eq(True)),
    ]:
        a = e[flag]
        out[name] = {
            "n": len(a),
            "days": a.day.nunique(),
            "dailyContribution": a.dayPart.sum(),
            "tradeContribution": a.net.sum() / len(e),
        }
        if name == "july":
            out[name]["without"] = summary(e[~flag])
    out["remainingTitle"] = summary(e[e.kind.str.endswith("N")])
    out["unpriced"] = []
    for r in e[e.status == 2].itertuples():
        item = s.loc[s.id == r.id]
        assert len(item) == 1
        t = item.iloc[0]
        hit = t.reason == "buys"
        out["unpriced"].append(
            {
                "code": r.code,
                "day": r.day,
                "event": r.net,
                "reason": t.reason,
                "buy": r.buy,
                "sale": t.sell if hit else None,
                "actualSim": t.pnl / t.paid if hit else None,
            }
        )
    assert np.isclose(out["daily"], e.dayPart.sum())
    return out


def main():
    info = json.loads((HERE / "filings.json").read_text())
    meta = pd.DataFrame(info).set_index("id")
    meta["readable"] = meta.length.fillna(0) > 120
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str, "code": str})
    assert set(e.id) == set(meta.index)
    x = e.merge(
        meta[["readable", "issue", "transfer", "terms"]],
        left_on="id",
        right_index=True,
        validate="one_to_one",
    )
    f = pd.read_csv(HERE / "fills.csv.gz", dtype={"id": str})
    z = {
        "files": len(meta),
        "readable": int(meta.readable.sum()),
        "code": int(meta.codeFound.sum()),
        "terms": int(meta.terms.sum()),
        "issue": int(meta.issue.sum()),
        "transfer": int(meta.transfer.sum()),
        "missing": meta[~meta.readable].index.tolist(),
    }
    for k in "PL":
        g = x[x[k]].dropna(subset=["industry", "style", "tape"]).copy()
        g["dayPart"] = g.net / g.groupby("day").net.transform("size") / g.day.nunique()
        z[k] = breakdown(g, f[f.rule == k])
    (HERE / "explain.json").write_text(json.dumps(z, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
