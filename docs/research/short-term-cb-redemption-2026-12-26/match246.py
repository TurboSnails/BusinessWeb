"""Post-only redemption size checks, no inputs to trade selection."""

import pandas as pd

from fetch246 import HERE, f


def match(ann, terms):
    issue = terms[
        (terms.stock == ann.code)
        & ((terms.end - pd.Timestamp(ann.date)).abs().dt.days <= 15)
        & terms.scale.gt(0)
    ]
    if len(issue) != 1:
        return {"reason": "nonunique" if len(issue) else "absent"}
    x = issue.iloc[0]
    if ann.bond and x.bond not in ann.bond.split():
        return {"reason": "code"}
    if not ann.count.isdigit():
        return {"reason": "quantity"}
    n = round(x.scale * 1e6)
    assert 0 <= int(ann.count) <= n
    return {
        "reason": "ok",
        "cb": x.bond,
        "name": x["name"],
        "issue_qty": n,
        "ratio": int(ann.count) / n,
        "end": x.end.strftime("%F"),
    }


def main():
    raw = pd.read_csv(HERE / "roster.csv", dtype=str, keep_default_na=False)
    fields = pd.read_csv(HERE / "fields.csv", dtype=str, keep_default_na=False)
    z = raw[raw.tag == "use"].merge(fields[["id", "bond"]], on="id", validate="1:1")
    t = pd.DataFrame(
        [
            {
                "stock": r["CONVERT_STOCK_CODE"],
                "end": pd.Timestamp(r["DELIST_DATE"]),
                "scale": r["ACTUAL_ISSUE_SCALE"],
                "bond": r["SECURITY_CODE"],
                "name": r["SECURITY_NAME_ABBR"],
            }
            for r in f.read(f.SNAP)["cb_list"]
            if r["DELIST_DATE"]
            and r["DELIST_DATE"] < "2023-09-01"
            and not r["SECURITY_CODE"].startswith("404")
        ]
    )
    out = []
    for r in z[z.type == "R"].itertuples():
        g = z[(z.type == "A") & (z.code == r.code) & (z.D <= r.date)].sort_values("D")
        a = {
            "id": r.id,
            "code": r.code,
            "date": r.date,
            "quantity": r.count,
            **match(r, t),
        }
        if len(g):
            s = g.iloc[-1]
            lag = (pd.Timestamp(r.date) - pd.Timestamp(s.D)).days
            if lag <= 30:
                a.update(anchor=s.id, deadline=s.D, lag=lag)
        out.append(a)
    x = pd.DataFrame(out)
    x.to_csv(HERE / "residual.csv", index=False)
    print(x.reason.value_counts(), x.ratio.describe(), x.lag.describe())


if __name__ == "__main__":
    main()
