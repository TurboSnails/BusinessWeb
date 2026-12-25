"""Post-hoc independent price checks and volume in the actual delay interval."""

import pandas as pd

from fetch211 import HERE, read, write
from replay211 import FEE, labels
from stats211 import sizes


def daily(x, bars, vendor):
    out = []
    qq = {
        (k, d): list(map(float, values))
        for k, items in vendor.items()
        for item in items
        for d, *values in item["rows"]
    }
    z = pd.read_csv(HERE / "checks.csv", dtype={"code": str})
    vols = z[z.scale == 60].set_index(["code", "date"]).volume.to_dict()
    for r in x.itertuples():
        row = {
            "uid": r.uid,
            "leg": r.leg,
            "entry": r.entry,
            "code": r.code,
            "end": r.end,
            "missed": r.allowed == False,
            "pnl": r.pnl,
        }
        out.append(row)
        for side, d, ref in [
            ("buy", r.entry, r.open_buy),
            ("sell", r.end, r.open_sell),
        ]:
            if (r.code, d) not in qq:
                continue
            op, _, high, low, v = qq[r.code, d]
            b = bars["60-" + r.code]["days"][d]
            row[side + "_diff"] = op - ref
            row[side + "_vol_diff"] = v * 10 - vols[r.code, d]
            row[side + "_outside"] = any(
                rec[2] > high + 0.00100001 or rec[3] < low - 0.00100001
                for rec in b
                if rec[0] <= "15:00"
            )
        if "buy_diff" in row and "sell_diff" in row:
            row["alt"] = r.qty * (
                qq[r.code, r.end][0] * (1 - FEE) - qq[r.code, r.entry][0] * (1 + FEE)
            )
    df = pd.DataFrame(out)
    df.to_csv(HERE / "vendor_check.csv", index=False, float_format="%.9f")
    missed = df[df.missed & df.alt.notna()]
    return {
        "n": len(df),
        "paired": int(df.alt.notna().sum()),
        "ops": int(df[["buy_diff", "sell_diff"]].count().sum()),
        "max_open": df[["buy_diff", "sell_diff"]].abs().max().max(),
        "max_vol": df[["buy_vol_diff", "sell_vol_diff"]].abs().max().max(),
        "outside": int(df[["buy_outside", "sell_outside"]].eq(True).sum().sum()),
        "missed": len(missed),
        "alt": missed.alt.sum(),
        "orig": missed.pnl.sum(),
    }


def fine_time(x, bars, coarse, fine):
    primary = x[(x.scale == coarse) & (x.status == "ok")].set_index("uid")
    other = x[(x.scale == fine) & (x.status == "ok")].set_index("uid")
    primary = primary.loc[primary.index.intersection(other.index)]
    other = other.loc[primary.index]
    assert primary.pnl.equals(other.pnl)
    rows = []
    for r in primary[primary.allowed.eq(True)].itertuples():
        b, s = [
            bars[f"{fine}-{r.code}"]["days"][day][coarse // fine]
            for day in (r.entry, r.end)
        ]
        assert b[0] == s[0] == labels(fine)[coarse // fine]
        assert b[1] == r.later_buy and s[1] == r.later_sell
        bad = r.qty * (s[3] * (1 - FEE) - min(r.cap, b[2]) * (1 + FEE))
        unit = 10 if r.code.startswith("11") else 1
        rows.append(
            {
                "uid": r.Index,
                "leg": r.leg,
                "code": r.code,
                "entry": r.entry,
                "end": r.end,
                "coarse": coarse,
                "fine": fine,
                "end_label": b[0],
                "buy_share": r.qty / (b[-1] * unit),
                "sell_share": r.qty / (s[-1] * unit),
                "both": r.both,
                "worst": bad if b[2] <= r.cap else min(0.0, bad),
            }
        )
    d = pd.DataFrame(rows)
    summary = {
        "n": len(primary),
        "open": primary.pnl.sum(),
        "coarse": primary.both.sum(),
        "fine": other.both.sum(),
        "filled": len(d),
        "buy": sizes(d.buy_share),
        "sell": sizes(d.sell_share),
        "worst": d.worst.sum(),
    }
    return d, summary


def leave_out(z):
    items = {}
    for leg in ["R", "M", "MR"]:
        x = z[(z.status == "ok") & z.leg.isin(list(leg))]
        rows = {}
        for year in sorted(set(x.entry.str[:4])):
            a = x[x.entry.str[:4] != year]
            daily = (a["shift"] - a.control_shift).groupby(a.entry).mean().dropna()
            rows[year] = {
                "n": len(a),
                "profit": a.both.sum(),
                "days": len(daily),
                "diff": daily.mean(),
            }
        items[leg] = rows
    return items


def main():
    bars = read(HERE / "bars.json.gz")
    t = pd.read_csv(HERE / "targets.csv", dtype={"code": str})
    x = t[t.scale == 60]
    rows = []
    summary = {}
    for i, j in [(60, 15), (60, 5), (15, 5)]:
        records, summary[f"{i}/{j}"] = fine_time(t, bars, i, j)
        rows.append(records)
    pd.concat(rows).to_csv(HERE / "fine.csv", float_format="%.12f", index=False)
    summary["leave_out"] = leave_out(x)
    summary["vendor"] = daily(x, bars, read(HERE / "vendor.json.gz"))
    write(HERE / "cross.json", summary)


if __name__ == "__main__":
    main()
