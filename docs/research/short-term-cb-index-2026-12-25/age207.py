"""After-the-fact age alignment. Donors can be from the future."""

from datetime import date
from statistics import mean

import pandas as pd

from events207 import HERE, data, days, tradable, trade, write
from stats207 import events


def main():
    info, q, em, _ = data()
    ds = days()
    ix = {d: i for i, d in enumerate(ds)}
    rows = events()
    selected = rows[rows.rule.eq("M1P")]
    donors = [k for k, r in info.items() if "2020-04" <= r["listed"][:7] <= "2026-09"]
    cache = {}

    def old(i):
        if i not in cache:
            d = ds[i - 1]
            vals = [
                trade(ds, q[k], i)["gross"]
                for k, r in info.items()
                if r["listed"] <= ds[i - 51]
                and (date.fromisoformat(d) - date.fromisoformat(r["issue"])).days <= 270
                and tradable(info, q, em, k, d)
            ]
            assert vals
            cache[i] = mean(vals)
        return cache[i]

    out = []
    for r in selected.itertuples():
        i = ix[r.entry]
        age = i - ix[r.listed]
        assert abs(old(i) - r.A_gross) < 1e-10
        pool = []
        day = date.fromisoformat(r.entry)
        for k in donors:
            if k == r.code or k[:2] != r.code[:2]:
                continue
            j = ix[info[k]["listed"]] + age
            if (
                j + 15 >= len(ds)
                or ds[j][:7] != ds[j + 5][:7]
                or abs((date.fromisoformat(ds[j]) - day).days) > 183
            ):
                continue
            if not tradable(info, q, em, k, ds[j - 1]):
                continue
            pool.append(
                (
                    abs(q[k][ds[j - 1]][1] - q[r.code][ds[i - 1]][1]),
                    abs(info[k]["size"] - r.size),
                    k,
                    j,
                )
            )
        if len(pool) < 3:
            continue
        chosen = sorted(pool)[:3]
        raw = mean(trade(ds, q[k], j)["net"] for _, _, k, j in chosen)
        ctrl = mean(old(j) for _, _, k, j in chosen)
        out.append(
            {
                "month": r.month,
                "code": r.code,
                "age": age,
                "entry": r.entry,
                "net": r.net,
                "A": r.A_gross,
                "donors": " ".join(k for _, _, k, _ in chosen),
                "dates": " ".join(ds[j] for _, _, k, j in chosen),
                "other": raw,
                "other_A": ctrl,
                "gap": r.net - raw,
                "adjusted": r.net - raw - r.A_gross + ctrl,
            }
        )
    x = pd.DataFrame(out)
    x.to_csv(HERE / "age.csv", index=False)
    monthly = x.groupby("month").mean(numeric_only=True)
    result = {
        "n": len(x),
        "months": len(monthly),
        "overall": monthly.mean().to_dict(),
        "early": monthly[monthly.index < "2024"].mean().to_dict(),
        "later": monthly[monthly.index >= "2024"].mean().to_dict(),
    }
    write(HERE / "age.json", result)
    print(result)


if __name__ == "__main__":
    main()
