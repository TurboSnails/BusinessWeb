"""Budget stress, daily capacity proxies and realized month concentration."""

import pandas as pd

from events207 import HERE, data, read, write
from stats207 import book, events


def main():
    t = events()
    t = t[t.rule.eq("M1P")]
    look = read(HERE / "orders.json.gz")["M1P"]
    full = {str(bp): book(t, look, bp / 10000) for bp in [15, 30, 50, 100]}
    full["late"] = book(t, look, field="late")
    assert full["15"] == read(HERE / "accounts.json.gz")["M1P"]
    z = pd.DataFrame(full["15"]["orders"])
    _, q, _, _ = data()
    for name in ["entry", "end"]:
        z[name + "_volume"] = [q[r.code][getattr(r, name)][2] for r in z.itertuples()]
        z[name + "_share"] = z.qty / z[name + "_volume"]
    z.to_csv(HERE / "executions.csv", index=False)
    monthly = z.groupby("month").pnl.sum()
    y = z.groupby(z.entry.str[:4]).pnl.sum()
    res = {
        "accounts": {k: r["summary"] for k, r in full.items()},
        "year": y.to_dict(),
        "drop_best": monthly.sum() - monthly.max(),
        "drop_five": monthly.sum() - monthly.nlargest(5).sum(),
        "drop_ten": z.pnl.sum() - z.pnl.nlargest(10).sum(),
        "best": monthly.idxmax(),
        "best_total": monthly.max(),
        "n_months": len(monthly),
        "positive": int(monthly.gt(0).sum()),
        "top_five": monthly.nlargest(5).to_dict(),
        "max_buy": z.entry_share.max(),
        "max_sell": z.end_share.max(),
        "gt1": int(z[["entry_share", "end_share"]].max(axis=1).gt(0.01).sum()),
    }
    for label, g in t.groupby(t.entry.ge("2022-08-01")):
        a = g.groupby("month").mean(numeric_only=True)
        res["new" if label else "old"] = {
            "months": len(a),
            "net": a.net.mean(),
            "A": (a.net - a.A_gross).mean(),
            "B": (a.net - a.B_gross).mean(),
        }
    write(HERE / "stress.json", res)
    write(HERE / "stress_books.json.gz", full)
    for k, v in res["accounts"].items():
        print(
            k,
            v["trades"] if "trades" in v else v["n"],
            round(v["annual"] * 100, 3),
            round(v["drawdown"] * 100, 3),
        )
    print({k: v for k, v in res.items() if k not in ["accounts", "year"]})


if __name__ == "__main__":
    main()
