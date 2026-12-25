"""Post hoc matched comparison. No trading return uses the close-to-open gap."""

from collections import defaultdict
from statistics import mean

from allot189 import HERE, np, pd, read, save, store, sys, write

sys.path.insert(0, str(HERE.parent / "short-term-volume-2026-12-25"))
from engine import boot
from l173 import patterns


def panel():
    events = read("events")
    rows = [x for x in events["rows"] if x["status"] == "filled"]
    cal = pd.DatetimeIndex(events["days"])
    assert cal[-1] < store.lockbox_start("cn")
    x = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "code",
            "date",
            "volume",
            "amount",
            "open",
            "close",
            "close_adj",
            "open_adj",
            "is_suspended",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2017-01-01")),
            ("date", "<=", cal[-1]),
            ("code", "in", sorted({a["stock"] for a in rows})),
        ],
    )
    days = pd.DatetimeIndex(sorted(x.date.unique()))
    assert days[-1] == cal[-1] and days[days >= cal[0]].equals(cal)
    data = defaultdict(list)
    for a in rows:
        data[a["stock"]].append(a)
    matched = {}
    skipped = []
    raw_deviation = []
    for stock, g in x.groupby("code"):
        f = g.set_index("date").reindex(days)
        live = (f.volume.gt(0) & f.open.gt(0) & f.close.gt(0) & f.is_suspended.eq(False)).to_numpy(bool)
        qty = f.volume.to_numpy(float)
        sign = np.sign(f.close - f.open).to_numpy(float)
        for a in data[stock]:
            i = days.get_loc(a["date"])
            assert i >= 90 and days[i + 1].strftime("%F") == a["sell"]
            raw_deviation.append(abs(a["stock_out"] - f.open.iloc[i + 1] * a["qty"]))
            assert abs(a["stock_in"] - a["qty"] * f.open.iloc[i]) < 1e-6
            assert (f.amount.iloc[i : i + 2] > 0).all() and (qty[i : i + 2] > 0).all()
            times = i - np.arange(5) * 20
            ix = times + np.arange(-10, 1)[:, None]
            if not (live[ix].all() and live[times + 1].all()):
                skipped.append(a["bond"])
                continue
            v, s = qty[ix], sign[ix]
            rules = patterns(v, s, f.close_adj.to_numpy()[times + np.arange(-59, 1)[:, None]])[0]
            gap = f.open_adj.to_numpy()[times + 1] / f.close_adj.to_numpy()[times] - 1
            assert np.isfinite(gap).all() and abs(gap[0] - a["stock_after"]) < 1e-8
            matched[a["bond"]] = {
                "days": days[times].strftime("%F").tolist(),
                "gap": gap.tolist(),
                "volume": (v[-1] / np.median(v[:-1], axis=0)).tolist(),
                "up": ((s[-1] > 0) & (v[-1] > v[-2])).tolist(),
                "P0": rules[0].tolist(),
                "P2": rules[2].tolist(),
            }
    assert len(matched) + len(skipped) == len(rows)
    write("matched", matched)
    return matched, cal, skipped, raw_deviation


def summarize(panel, cal):
    out = {}

    def stat(rows):
        if not rows:
            return {"n": 0, "dates": 0}
        frame = pd.DataFrame(rows)
        f = frame.groupby("date").mean()
        x = f.pop("diff")
        est = boot(x, pd.Series(1.0, index=f.index), cal, 20)
        return dict(n=len(rows), dates=len(f), **f.mean().to_dict(), diff=est["mean"], t=est["t_hac"])

    for k in ("volume", "up", "P0", "P2"):
        levels = []
        case = []
        same = []
        for a in panel.values():
            d = pd.Timestamp(a["days"][0])
            v = a[k]
            g = a["gap"]
            past = mean(v[1:])
            levels.append({"date": d, "event": float(v[0]), "baseline": past, "diff": v[0] - past})
            if k == "volume" or not v[0]:
                continue
            case.append({"date": d, "event": g[0], "negative": float(g[0] < 0), "diff": g[0]})
            old = [r for r, b in zip(g[1:], v[1:]) if b]
            if old:
                same.append({"date": d, "event": g[0], "baseline": mean(old), "diff": g[0] - mean(old)})
        out[k] = {"rate": stat(levels)}
        if case:
            out[k].update(
                gap=stat(case), paired_gap=stat(same), negative_count=sum(r["event"] < 0 for r in case)
            )
    return out


if __name__ == "__main__":
    z, cal, missed, dev = panel()
    r = {
        "complete": len(z),
        "skipped": missed,
        "raw_difference_count": sum(bool(x > 1e-5) for x in dev),
        "raw_difference_max": float(max(dev)),
        "groups": summarize(z, cal),
    }
    save("direction", r)
    print(r)
