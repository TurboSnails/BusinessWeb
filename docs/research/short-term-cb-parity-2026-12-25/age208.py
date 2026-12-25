"""Reuse original non-month-end comparisons; never choose replacement peers."""

from collections import Counter
from datetime import date
from statistics import mean

import pandas as pd

from parity208 import (
    DS,
    HERE,
    IX,
    SRC,
    decompose,
    e,
    fit,
    prices,
    read,
    residual,
    write,
)
from stats208 import interval, table


def desc(a):
    keys = ["adj", "resid", "rerating", "parity", "new_resid", "other_resid"]
    t = a.groupby("month")[keys].mean()
    return {
        "n": len(a),
        "months": len(t),
        "positive": int(t.resid.gt(0).sum()),
        "monthly": t.mean().to_dict(),
        "pooled": a[keys].mean().to_dict(),
    }


def main():
    info, q, em, _ = e.data()
    cp = prices()
    old = {}

    def controls(i):
        if i not in old:
            d = DS[i - 1]
            good = []
            all_gross = []
            for k, x in info.items():
                if (
                    x["listed"] > DS[i - 51]
                    or (date.fromisoformat(d) - date.fromisoformat(x["issue"])).days
                    > 270
                    or not e.tradable(info, q, em, k, d)
                ):
                    continue
                t = e.trade(DS, q[k], i)
                all_gross.append(t["gross"])
                _, v = decompose(k, t, DS[i + 5], q, em, cp)
                if v:
                    good.append(v)
            old[i] = (mean(all_gross), fit(good), len(good))
        return old[i]

    pairs = pd.read_csv(SRC / "age.csv", dtype={"code": str})
    legs = []
    rows = []
    for r in pairs.itertuples():
        part = []
        for j, (k, d) in enumerate(
            zip([r.code, *r.donors.split()], [r.entry, *r.dates.split()], strict=True)
        ):
            i = IX[d]
            assert i - IX[info[k]["listed"]] == r.age
            assert (d[:7] != DS[i + 5][:7]) == (j == 0)
            t = e.trade(DS, q[k], i)
            flag, x = decompose(k, t, DS[i + 5], q, em, cp)
            avg, model, n = controls(i)
            z = {
                "target": r.code,
                "month": r.month,
                "j": j,
                "code": k,
                "day": d,
                "net": t["net"],
                "avg": avg,
                "n_old": n,
                "reason": flag,
            }
            if x:
                if model is None:
                    z["reason"] = "no_model"
                else:
                    coef, lo, hi = model
                    z.update(
                        resid=residual(x, coef),
                        inside=lo <= x["change"] <= hi,
                        rerating=x["rerating"],
                        parity=x["parity"],
                    )
            legs.append(z)
            part.append(z)

        def gap(key, ls=part):
            return ls[0][key] - mean(v[key] for v in ls[1:])

        adj = gap("net") - gap("avg")
        assert abs(adj - r.adjusted) < 1e-9
        missing = next(
            (
                ("target_" if not v["j"] else "donor_") + v["reason"]
                for v in part
                if v["reason"] != "ok"
            ),
            None,
        )
        a = {"code": r.code, "month": r.month, "reason": missing or "ok", "adj": adj}
        if not missing:
            a.update(
                resid=gap("resid"),
                rerating=gap("rerating"),
                parity=gap("parity"),
                inside=all(v["inside"] for v in part),
                new_resid=part[0]["resid"],
                other_resid=mean(v["resid"] for v in part[1:]),
            )
        rows.append(a)
    x = pd.DataFrame(rows)
    tx = pd.DataFrame(legs)
    tx.to_csv(HERE / "age_legs.csv", index=False)
    x.to_csv(HERE / "age.csv", index=False)
    v = x[x.reason.eq("ok")]
    best = read(HERE / "results.json")["after"]["best5"]
    out = {
        k: desc(f)
        for k, f in [
            ("all", v),
            ("early", v[v.month < "2024"]),
            ("later", v[v.month >= "2024"]),
            ("trim", v[~v.month.isin(best)]),
            ("inside", v[v.inside.eq(True)]),
        ]
    }
    a = tx[tx.target.isin(v.code) & tx.j.ne(0)]
    out.update(
        reasons=dict(Counter(x.reason)),
        donors=a.code.nunique(),
        windows=len(a.drop_duplicates(["code", "day"])),
        reuse=int(a.code.value_counts().max()),
        ci=interval(
            v.groupby("month").resid.mean(),
            table("monthly").query('phase=="after"').month.tolist(),
        ),
    )
    write(HERE / "age.json", out)
    print(out)


if __name__ == "__main__":
    main()
