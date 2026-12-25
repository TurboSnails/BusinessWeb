"""Post-hoc decomposition, never used for changing the strategy."""

from bisect import bisect_left
from statistics import mean

import numpy as np

from data202 import HERE, PREV, TAPE, read, write
from seollal202 import describe, prepare

CN = HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz"


def local():
    raw = read(CN)
    pair = []
    for sym in ("510300", "510500"):
        fh = raw["fhsp"][sym]
        cash = {x["ex"]: x["per10"] / 10 for x in fh["dividends"]}
        assert not any(
            x["date"] >= "2014" and x["date"][5:7] <= "03" for x in fh["splits"]
        )
        pair.append(
            {
                d: {"c": c, "cash": cash.get(d, 0)}
                for d, _, c, *_ in raw["kline"][sym + "_fqt0"]
                if d >= "2014" and d[5:7] <= "03"
            }
        )
    assert set(pair[0]) == set(pair[1])
    return sorted(pair[0]), pair


def spread(pair, ds):
    def gross(q):
        return (q[ds[-1]]["c"] + sum(q[d]["cash"] for d in ds[1:])) / q[ds[0]]["c"]

    return gross(pair[1]) - gross(pair[0])


def paired(cal, us):
    ds, cn = local()
    prior = read(PREV)["510500"]["rows"]
    anchors = [x["cny"] for x in prior]
    matches = []
    matrix = []
    for r in prior:
        year = r["cny"][:4]
        dates = [d for d in ds if d.startswith(year)]

        def window(a, dates=dates, year=year):
            j = bisect_left(dates, year + a[4:])
            w = dates[j - 4 : j + 3]
            assert len(w) == 7
            return w

        orig = window(r["cny"])
        assert orig[0] == r["start"] and orig[-1] == r["end"]
        cn_diff = spread(cn, orig)
        assert abs(cn_diff - r["gross"]) < 1e-12
        left, right = [bisect_left(cal, x) - 1 for x in (r["start"], r["end"])]
        w = cal[left : right + 1]
        assert right > left and w[0][:4] == year and w[-1][:4] == year
        edge = spread(us, w)
        grid = [window(a) for a in anchors]
        combined = [spread(cn, q) for q in grid]
        matrix.append(combined)
        matches.append(
            {
                "year": year,
                "start": orig[0],
                "end": orig[-1],
                "cn": cn_diff,
                "us_open": w[0],
                "us_end": w[-1],
                "us_intervals": right - left,
                "us": edge,
                "delta": cn_diff - edge,
                "coincide": grid.count(orig),
                "starts": [q[0] for q in grid],
                "extra": cn_diff - mean(combined),
            }
        )
    values = np.asarray(matrix)
    n = len(values)
    assert n == 13 and np.allclose(values.diagonal(), [x["cn"] for x in matches])
    perm = np.random.default_rng(20202).permuted(
        np.tile(np.arange(n), (100000, 1)), axis=1
    )
    draws = values[np.arange(n), perm].mean(axis=1)
    actual = values.diagonal().mean()
    return {
        "rows": matches,
        "anchors": anchors,
        "grid": matrix,
        "means": {
            k: describe([x[k] for x in matches])
            for k in ("cn", "us", "us_intervals", "delta", "extra")
        },
        "trim": mean(sorted(x["delta"] for x in matches)[:-2]),
        "same": sum(x["coincide"] for x in matches),
        "ordinary": float(values.mean()),
        "band": np.quantile(draws, [0.025, 0.975]).tolist(),
        "tail": (int((draws >= actual - 1e-14).sum()) + 1) / 100001,
    }


def overnight(cal, us):
    rows = []
    for e in read(HERE / "events.json")["US"]:
        prev, cur = e["days"][3:5]
        j = cal.index(cur)

        def gaps(k):
            a, b = cal[k - 1 : k + 1]

            def single_gap(q):
                return (q[b]["o"] + q[b]["cash"]) / q[a]["c"] - 1

            return single_gap(us[1]) - single_gap(us[0])

        gap = gaps(j)
        assert prev == cal[j - 1] and abs(gap - e["full"]["segments"][1]) < 1e-12
        intra = us[1][cur]["c"] / us[1][cur]["o"] - us[0][cur]["c"] / us[0][cur]["o"]
        ordinary = mean(gaps(j + int(k)) for k in e["full"]["controls"])
        rows.append(
            {
                "date": cur,
                "gap": gap,
                "day": intra,
                "opposite": gap * intra < 0,
                "ordinary": ordinary,
                "extra": gap - ordinary,
                "combined": spread(us, [prev, cur]),
            }
        )
    return {
        "rows": rows,
        "flips": sum(r["opposite"] for r in rows),
        "positive_to_negative": sum(r["gap"] > 0 and r["combined"] < 0 for r in rows),
        "stats": {
            k: describe([r[k] for r in rows])
            for k in ["gap", "day", "combined", "ordinary", "extra"]
        },
    }


def main():
    cal, us, _ = prepare(read(TAPE), "US")
    a = paired(cal, us)
    g = overnight(cal, us)
    write(HERE / "alignment.json", {"paired": a, "gaps": g})
    print({k: v for k, v in a.items() if k not in ["rows", "anchors", "grid"]})
    print({k: v for k, v in g.items() if k != "rows"})


if __name__ == "__main__":
    main()
