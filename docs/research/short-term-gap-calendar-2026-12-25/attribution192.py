"""Post-result accounting differences only. No extra screen or order."""

import gzip
import json

import pandas as pd

from calendar192 import GAP, HERE, write


def main():
    logs = json.loads(gzip.decompress((HERE / "accounts.json.gz").read_bytes()))
    x = pd.read_csv(HERE / "events.csv", dtype={"code": str})
    old = pd.read_csv(GAP / "events.csv", dtype={"code": str})
    trades = {}
    for k in ["main", "old_dated"]:
        f = pd.DataFrame(
            logs[k]["trades"], columns=["day", "code", "buy", "sell", "qty", "paid", "received"]
        )
        trades[k] = f.assign(pnl=f.received - f.paid).set_index(["day", "code"]).pnl
    pnl = pd.concat(trades, axis=1)
    where = pd.Series("both", index=pnl.index)
    where.loc[pnl.main.isna()] = "old_only"
    extra = pnl.old_dated.isna()
    where.loc[extra] = "new_on_existing_date"
    where.loc[extra & ~pnl.index.get_level_values("day").isin(old.day)] = "new_date"
    pnl["diff"] = pnl.main.fillna(0) - pnl.old_dated.fillna(0)
    part = {k: {"n": len(g), **g.sum().to_dict()} for k, g in pnl.groupby(where)}
    out = {"transactions": part, "difference": pnl["diff"].sum()}
    for name, g in x[x.n > 0].groupby("new_day"):
        v = g.groupby("day")[["net0", "ctrl_net0", "edge", "both"]].mean()
        out["new_day" if name else "existing_day"] = {"n": len(g), "dates": len(v), **v.mean().to_dict()}
    r = pd.read_csv(HERE / "roster.csv")
    out["dates_from"] = x.day.min()
    out["dates_to"] = x.day.max()
    out["early_removed"] = len(r[r.day < "2013"])
    out["main_overlap"] = (
        x.merge(old[["day", "code", "record"]], on=["day", "code"]).record.value_counts().to_dict()
    )
    for name, data in logs.items():
        curve = pd.DataFrame(data["path"], columns=["day", "cash", "held", "nav"])
        v = curve[curve.day >= "2013-01-01"]
        years = (pd.to_datetime(v.day.iloc[-1]) - pd.to_datetime(v.day.iloc[0])).days / 365.25
        out[name] = {
            "cagr_from_2013": float(
                (v.nav.iloc[-1] / curve[curve.day < "2013"].nav.iloc[-1]) ** (1 / years) - 1
            )
        }
    write("attribution.json", out)
    print(out)


if __name__ == "__main__":
    main()
