"""Reconcile R5 with book and timing data. Compare terminal marks for unresolved exits."""

import numpy as np
import pandas as pd

from events209 import DS, HERE, IX, m, market, read, write
from stats209 import events
from trade209 import FEE


def account():
    _, q, em, _ = market()
    book = read(HERE / "accounts.json.gz")["R5"]["primary"]
    tails = {v["id"] for v in read(HERE / "tails.json")}
    rows = []
    for trade in book["orders"]:
        k = trade["code"]
        p = q[k]
        d = trade["entry"]
        end = trade["end"]
        qty = trade["qty"]
        i = IX[d]
        j = IX[end]
        prev = p[DS[i - 1]][1]
        opening = p[d][0]
        closing = p[d][1]
        overnight = rest = 0
        last = closing
        for n in range(i + 1, j + 1):
            op, cl, _ = p.get(DS[n], (last, last, 0))
            overnight += qty * (op - last)
            if n < j:
                rest += qty * (cl - op)
            last = cl
        first = qty * (closing - opening)
        fees = -qty * FEE * (opening + p[end][0])
        assert np.isclose(
            overnight + rest + first + fees, trade["pnl"], atol=1e-6, rtol=0
        )
        rows.append(
            dict(
                **trade,
                gap_excluded=qty * (opening - prev),
                first=first,
                overnight=overnight,
                rest=rest,
                fees=fees,
                buy_ratio=qty / p[d][2],
                sell_ratio=qty / p[end][2],
                tail=trade["id"] in tails,
                buy_check=m.good(q, em, k, d),
                sell_check=m.good(q, em, k, end),
            )
        )
    frame = pd.DataFrame(rows)
    frame.to_csv(HERE / "path.csv", index=False)
    return frame


def terminal():
    failed = []
    for r in read(HERE / "orders.json.gz"):
        for field in ("primary", "late"):
            for k, t in r[field].items():
                if t["status"] == "unresolved":
                    failed.append(
                        {
                            "rule": r["rule"],
                            "id": r["id"],
                            "code": k,
                            "target": r["code"],
                            "field": field,
                            "entry": t["entry"],
                            "end": t["end"],
                            "role": "new"
                            if k == r["code"]
                            else "".join(x for x in "AB" if k in r[x]),
                            "last": t["last"],
                        }
                    )
    return failed


def summarize(x):
    by_entry = x.groupby("entry").pnl.sum()
    by_code = x.groupby("code").pnl.sum()
    return {
        "n": len(x),
        "pnl": x.pnl.sum(),
        "wins": int(x.pnl.gt(0).sum()),
        "median": float((x.pnl / x.cost).median()),
        "days": len(by_entry),
        "codes": len(by_code),
        "drop10": by_entry.sum() - by_entry.nlargest(10).sum(),
        "drop20": by_entry.sum() - by_entry.nlargest(20).sum(),
        "drop_code": by_code.sum() - by_code.nlargest(10).sum(),
        "legs": x[["gap_excluded", "first", "overnight", "rest", "fees"]]
        .sum()
        .to_dict(),
    }


def timed(x):
    u = events().query('rule=="R5"')
    timing = pd.read_csv(HERE / "timing.csv", dtype={"id": str})
    a = u.merge(timing[["id", "timing"]], on="id", validate="one_to_one")
    assert len(a) == len(u)
    out = {}
    for name, z in a.groupby("timing"):
        g = z.groupby("entry").mean(numeric_only=True)
        b = x[x.id.isin(z.id)]
        out[name] = {
            "n": len(z),
            "days": len(g),
            "net": g.net.mean(),
            "a": (g.net - g.A_gross).mean(),
            "b": (g.net - g.B_gross).mean(),
            "fills": len(b),
            "profit": b.pnl.sum(),
            "top": int(b["tail"].sum()),
        }
    assert abs(sum(v["profit"] for v in out.values()) - x.pnl.sum()) < 1e-6
    return out


def main():
    x = account()
    peak = x[["buy_ratio", "sell_ratio"]].max(axis=1)
    out = {
        "full": summarize(x),
        "pre": summarize(x[x.entry < m.CHANGE]),
        "post": summarize(x[x.entry >= m.CHANGE]),
        "years": x.groupby(x.entry.str[:4]).pnl.sum().to_dict(),
        "entry": x.groupby("entry").pnl.sum().to_dict(),
        "code": x.groupby("code").pnl.sum().to_dict(),
        "max_buy": x.buy_ratio.max(),
        "max_sell": x.sell_ratio.max(),
        "gt1": int(peak.gt(0.01).sum()),
        "large_pnl": x.loc[peak.gt(0.01), "pnl"].sum(),
        "both_checks": int((x.buy_check & x.sell_check).sum()),
        "tail_ok": int((x["tail"] & x.buy_check & x.sell_check).sum()),
        "unresolved": terminal(),
    }
    out["timing"] = timed(x)
    write(HERE / "diagnosis.json", out)
    print({k: v for k, v in out.items() if k not in ["entry", "code", "unresolved"]})
    print(out["unresolved"])


if __name__ == "__main__":
    main()
