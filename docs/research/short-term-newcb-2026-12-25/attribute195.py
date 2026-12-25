"""R10 parity decomposition on a common set of on-time fills."""

import gzip
import json
from collections import Counter

import numpy as np
import pandas as pd
from newcb195 import HERE, SNAP, Market, decode


def components(x, v1, v2):
    gross = x["sell"] / x["quote"] - 1
    ratio = v2 / v1
    residual = ratio * ((x["sell"] / v2) / (x["quote"] / v1) - 1)
    assert abs(gross - (ratio - 1) - residual) < 1e-10
    return np.array([gross, ratio - 1, residual])


def main():
    events = json.loads(gzip.decompress((HERE / "events.json.gz").read_bytes()))
    account = json.loads(gzip.decompress((HERE / "accounts.json.gz").read_bytes()))[
        "R10"
    ]
    market = Market()
    snap = json.loads(gzip.decompress(SNAP.read_bytes()))
    cp = {}
    for k, rec in snap["cb_daily_cols"].items():
        if k in market.q:
            cp[k] = {
                snap["dates"][i]: price
                for i, price in zip(
                    np.cumsum(rec["d"]), decode(rec["p"], 100), strict=True
                )
                if snap["dates"][i] <= market.days[-1]
            }
    sample = []
    pnl = []
    statuses = Counter()
    for r in events:
        if r["status"] != "ok":
            continue
        k = r["code"]
        d = r["date"]
        book = r["ten"]["main"]
        q = book[k]
        if q["qty"]:
            amount = q["qty"] * (q["sell"] * 0.9985 - q["quote"] * 1.0015)
            pnl.append(
                {
                    "date": d,
                    "exchange": k[:2],
                    "year": d[:4],
                    "pnl": amount,
                    "executed": k in account["orders"],
                }
            )
        out = {}
        changes = set()
        for c, x in book.items():
            if x["status"] != "filled":
                break
            entry, exit_day = x["buy_day"], x["sell_day"]
            vals = [market.em[c].get(day, (0, None))[1] for day in [entry, exit_day]]
            if not all(vals):
                break
            out[c] = components(x, *vals)
            if cp[c].get(entry) != cp[c].get(exit_day):
                changes.add(c)
        else:
            row = {
                "date": d,
                "code": k,
                "changed": int(k in changes),
                "peer_changed": len(changes - {k}),
            }
            for label, values in [("new", out[k])] + [
                (j, np.mean([out[c] for c in r[j]], axis=0)) for j in ["a", "b"]
            ]:
                for col, v in zip(["gross", "parity", "other"], values, strict=True):
                    row[f"{label}_{col}"] = v
            sample.append(row)
            continue
        statuses[
            "unfilled_or_delayed" if x["status"] != "filled" else "missing_value"
        ] += 1
    df = pd.DataFrame(sample)
    df.to_csv(HERE / "components.csv", index=False)
    p = pd.DataFrame(pnl)
    cash = p[p.executed]
    assert set(p[~p.executed].date).issubset(
        {r["date"] for r in events if r["code"] in account["missed"]}
    )
    daily = cash.groupby("date").pnl.sum().sort_values(ascending=False)
    assert abs(daily.sum() - (account["nav"] - 1e6)) < 1e-6
    out = {
        "n": len(df),
        "days": df.date.nunique(),
        "excluded": dict(statuses),
        "changes": int(df.changed.sum()),
        "peer_changes": int(df.peer_changed.sum()),
        "means": df.groupby("date").mean(numeric_only=True).mean().to_dict(),
        "trades": len(cash),
        "pnl": daily.sum(),
        "top10": daily.iloc[:10].to_dict(),
        "pnl_ex10": daily.iloc[10:].sum(),
        "blocked_fills": int((~p.executed).sum()),
        "blocked_pnl": p[~p.executed].pnl.sum(),
        "calendar": cash.groupby("year").pnl.sum().to_dict(),
        "venue": cash.groupby("exchange").pnl.sum().to_dict(),
    }
    (HERE / "attribution.json").write_text(
        json.dumps(out, allow_nan=False, indent=2) + "\n"
    )
    print(out)


if __name__ == "__main__":
    main()
