"""Ex post support bounds using only same-venue published tenth-place turnovers."""

import numpy as np
import pandas as pd

from bounds238 import pairs, report
from run238 import HERE, KEY, direction, rank_only, save, source, write


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str, "venue": str},
        parse_dates=["day"],
    )


def interval(code, dates, flow, cap):
    observed = 0
    radius = 0
    missing = 0
    for day in dates:
        if day not in cap or not cap[day] > 0:
            return None
        if (code, day) in flow:
            val = flow[code, day]
            if not np.isfinite(val):
                return None
            observed += val
        else:
            radius += cap[day] + 1
            missing += 1
    return observed - radius, observed + radius, missing


def main():
    raw = source()
    z = rank_only(raw).merge(raw[KEY + ["DEAL_AMT"]], on=KEY, validate="one_to_one")
    z = z.merge(direction(raw), on=KEY, validate="one_to_one")
    cal = pd.DatetimeIndex(read("curves").day.unique()).sort_values()
    events = read("flows")
    results = {}
    blocks = []
    for key, start, end in [("past", -9, 0), ("future", 1, 5)]:
        cases = []
        for venue, r in z.groupby("venue"):
            cap = r[r.place == 10].set_index("day").DEAL_AMT.to_dict()
            flow = r.set_index(["code", "day"]).signed.to_dict()
            sub = events[events.venue == venue]
            for v in sub.itertuples():
                i = cal.get_loc(v.day)
                if i + start < 0 or i + end >= len(cal):
                    continue
                a = interval(v.code, cal[i + start : i + end + 1], flow, cap)
                if a is not None:
                    cases.append((key, v.day, v.code, v.V, *a))
        df = pd.DataFrame(
            cases, columns=["period", "day", "code", "V", "low", "high", "missing"]
        )
        blocks.append(df)
        summary = {}
        for v, h in df.groupby("V"):
            summary["hit" if v else "other"] = {
                "n": len(h),
                "complete": int(h.missing.eq(0).sum()),
                "pos": int((h.low > 0).sum()),
                "neg": int((h.high < 0).sum()),
                "min": (h.low > 0).mean(),
                "max": (h.high > 0).mean(),
            }
        results[key] = summary
    save("unranked", pd.concat(blocks))
    matched = read("pairs_today").merge(
        read("strict"), on=["code", "day"], validate="one_to_one"
    )
    results["common"] = {
        "n": len(matched),
        "hit": matched.money_x.mean(),
        "base": matched.base_money_x.mean(),
        "strict": matched.base_money_y.mean(),
    }
    x = read("past")
    y = read("future")
    a = x.merge(
        y[KEY + ["money", "certain", "possible"]],
        on=KEY,
        validate="one_to_one",
        suffixes=("", "_next"),
    )
    results["both_n"] = len(a)
    results["both_hit"] = int(a.V.sum())
    for period, suff in [("past", ""), ("future", "_next")]:
        d = a[["code", "day", "V", "year"]].copy()
        for k in ["money", "certain", "possible"]:
            d[k] = a[k + suff]
        results["both_" + period] = report(pairs(d, False, False))
    write("coverage.json", results)
    print(results)


if __name__ == "__main__":
    main()
