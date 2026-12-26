"""L-263. Reconstruct L-173 P2 independently of availability of future holdings."""

import gzip
import json
import sys

import numpy as np
import pandas as pd
from fetch263 import HERE, rank_only, sample, source

sys.path.insert(0, str(HERE.parent / "short-term-volume-2026-12-25"))
import l173 as base
from bounds238 import bounds
from run238 import KEY, direction

START = "2017-07-03"
END = "2023-08-11"
GROUP = ["code", "year", "candle", "change"]
MEAS = ["up", "flat", "share", "later", "share5", "joint", "gross", "net"]


def save(df, name):
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(df.to_csv(index=False).encode(), mtime=0)
    )


def read():
    pack = json.loads(gzip.decompress((HERE / "source.json.gz").read_bytes()))
    rows = {}
    for key, pages in pack.items():
        data = [r for p in pages for r in p["rows"]]
        assert all(p["pages"] == len(pages) and p["count"] == len(data) for p in pages)
        assert len({(r[0], r[1]) for r in data}) == len(data)
        assert key == "base" or all(r[0] == key for r in data)
        rows[key] = data
    sel = sample(rows.pop("base"))
    pd.testing.assert_frame_equal(
        sel, pd.read_csv(HERE / "sample.csv", dtype={"code": str, "venue": str})
    )
    assert set(sel.code) == set(rows)
    d = pd.DataFrame(
        [r for block in rows.values() for r in block],
        columns=["code", "day", "venue", "hold", "repair"],
    )
    d.day = pd.to_datetime(d.day)
    assert (
        d.day.between("2017-06-01", "2023-08-25").all()
        and not d.duplicated(["code", "day"]).any()
    )
    assert (d.venue == d.code.map(sel.set_index("code").venue)).all()
    assert (d.hold.dropna() >= 0).all()
    return d, sel


def audit(raw, ranks, tape):
    ok = direction(raw).signed.notna()
    f = ranks.merge(
        raw.loc[ok, KEY + ["BUY_AMT", "SELL_AMT"]], on=KEY, validate="one_to_one"
    )
    a = tape.merge(f, on=KEY, validate="one_to_one")
    a = a[(a.low > 0.005) & (a.high >= a.low)].copy()
    a["lo"], a["hi"] = bounds(a.BUY_AMT.fillna(0), a.SELL_AMT.fillna(0), a.low, a.high)
    for name in ["delta", "prev", "next"]:
        a["ok_" + name] = a[name].between(a.lo, a.hi).where(a[name].notna())
    save(
        a[
            KEY
            + [
                "lo",
                "hi",
                "delta",
                "prev",
                "next",
                "repair",
                "ok_delta",
                "ok_prev",
                "ok_next",
            ]
        ],
        "bridge",
    )
    common = a.dropna(subset=["delta", "prev", "next"])
    return {
        "rows": len(a),
        "observed": int(a.delta.count()),
        "inside": int(a.ok_delta.sum()),
        "common": len(common),
        "same": int(common.ok_delta.sum()),
        "minus": int(common.ok_prev.sum()),
        "plus": int(common.ok_next.sum()),
        "repaired": int((a.delta == a.repair).sum()),
        "consistent": int((a.ok_delta.eq(True) & (a.delta == a.repair)).sum()),
    }


def tape_data(d, sel, m):
    raw = source()
    ranks = rank_only(raw)
    codes = sel.code.tolist()
    days = m.days[(m.days >= "2017-06-01") & (m.days <= "2023-08-25")]
    assert days[-1] < base.CUT <= pd.Timestamp("2023-11-01") and d.day.isin(days).all()
    prices = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "low",
            "high",
            "close",
            "ref_close",
            "volume",
            "amount",
            "is_suspended",
        ],
        filters=[
            ("date", ">=", days[0]),
            ("date", "<=", days[-1]),
            ("date", "<", base.CUT),
            ("code", "in", codes),
        ],
    )
    q = pd.MultiIndex.from_product([days, codes], names=["day", "code"]).to_frame(
        index=False
    )
    q = q.merge(sel, on="code", validate="many_to_one").merge(
        prices.rename(columns={"date": "day"}),
        on=["day", "code"],
        how="left",
        validate="one_to_one",
    )
    q = q.merge(d, on=KEY, how="left", validate="one_to_one")
    q = q.merge(ranks[KEY + ["place"]], on=KEY, how="left", validate="one_to_one")
    q = q.merge(
        ranks[["day", "venue"]].drop_duplicates().assign(board=True),
        on=["day", "venue"],
        how="left",
        validate="many_to_one",
    )
    q["off"] = q.place.isna() & q.board.eq(True)
    assert q.code.to_list() == codes * len(days)
    live = (q.volume > 0) & (q.open > 0) & (q.close > 0) & q.is_suspended.eq(False)
    q["vol"] = q.volume.where(live)
    q["candle"] = np.sign(q.close - q.open).where(live, 0).astype(int)
    q["change"] = np.sign(q.close - q.ref_close)
    q["ret"] = q.close / q.ref_close - 1
    n = len(codes)
    q["clean"] = (
        live & ((q.ref_close - q.close.shift(n)).abs() < 0.005) & (q.ref_close > 0)
    )
    q["delta"] = q.hold.diff(n).where(q.clean)
    q["prev"] = q.delta.shift(n)
    q["next"] = q.delta.shift(-n)
    q["year"] = q.day.dt.year
    q["board_seen"] = q.hold.notna() & q.board.eq(True)
    coverage = (
        q.groupby(["year", "layer"])
        .agg(
            total=("code", "size"),
            seen=("hold", "count"),
            complete_board=("board", "count"),
            on_board_date=("board_seen", "sum"),
            unchanged=("delta", lambda x: x.eq(0).sum()),
        )
        .reset_index()
    )
    avg = q.amount / q.vol
    meta = {
        "coverage": coverage.to_dict("records"),
        "volume_n": int(avg.count()),
        "volume_ok": int(avg.between(q.low - 0.005, q.high + 0.005).sum()),
        "bridge": audit(raw, ranks, q),
    }
    return q, days, codes, meta


def endpoints(q, n):
    def matrix(c):
        return pd.DataFrame(q[c].to_numpy().reshape(-1, n))

    h = matrix("hold")
    for lag, name in [(10, "past"), (5, "future")]:
        offset = 0 if name == "past" else -lag
        valid = matrix("clean").rolling(lag).sum().eq(lag)
        count = h.diff(lag).where(valid).shift(offset)
        total = matrix("vol").rolling(lag).sum().shift(offset)
        q[name] = count.to_numpy().ravel()
        q["vol" + str(lag)] = total.to_numpy().ravel()
    q["h0"] = q.hold.shift(n * 10)
    q["h5"] = q.hold.shift(-n * 5)
    q["up"] = q.past.gt(0).where(q.past.notna()).astype(float)
    q["flat"] = q.past.eq(0).where(q.past.notna()).astype(float)
    q["later"] = q.future.gt(0).where(q.future.notna()).astype(float)
    q["share"] = q.past / q.vol10
    q["share5"] = q.future / q.vol5
    # Supplemental descriptive cross-tab, added after checking Shanghai data.
    q["joint"] = q.up * q.later
    return q


def panel():
    d, sel = read()
    m = base.Market()
    q, days, codes, meta = tape_data(d, sel, m)
    n = len(codes)
    q = endpoints(q, n)
    v = q.vol.to_numpy().reshape(-1, n)
    sign = q.candle.to_numpy().reshape(-1, n)
    j = m.codes.get_indexer(codes)
    assert min(j) >= 0
    pieces = []
    for i in np.flatnonzero((days >= START) & (days <= END)):
        t = m.days.get_loc(days[i])
        masks, bases = base.patterns(
            v[i - 10 : i + 1], sign[i - 10 : i + 1], m.c[t - 59 : t + 1, j]
        )
        part = q.iloc[n * i : n * (i + 1)].copy()
        part["t"] = t
        part["hit"] = masks[2]
        part["trend"] = m.c[t, j] / m.c[t - 10, j] - 1
        part["gross"], part["net"], _, part["status"] = m.legs(t, j, t + 6)
        pieces.append(part[m.pool[t, j] & bases[2]])
    out = pd.concat(pieces, ignore_index=True)
    assert (out.status < 3).all() and np.isfinite(out.net).all()
    meta.update(
        base=len(out),
        hits=int(out.hit.sum()),
        source_rows=len(d),
        stocks=d.code.nunique(),
        missing_endpoints=int((out.h0.isna() | out.hold.isna()).sum()),
    )
    cols = [
        "day",
        "venue",
        "code",
        "layer",
        "year",
        "t",
        "candle",
        "change",
        "ret",
        "trend",
        "hit",
        "off",
        "h0",
        "hold",
        "h5",
        "past",
        "vol10",
        "future",
        "vol5",
        "status",
    ] + MEAS
    eligible = out[out.past.notna()][cols].reset_index(drop=True)
    assert np.isfinite(eligible[["ret", "trend", "share"]]).all().all()
    save(eligible, "eligible")
    return eligible, meta


def near(a, b):
    x = (a.ret.to_numpy()[:, None] - b.ret.to_numpy()) / 0.01
    y = (a.trend.to_numpy()[:, None] - b.trend.to_numpy()) / 0.03
    distance = x * x + y * y
    return np.where((abs(x) <= 1 + 1e-12) & (abs(y) <= 1 + 1e-12), distance, np.inf)


def match(z):
    assert z.index.equals(pd.RangeIndex(len(z)))
    links, opposites = [], []
    for _, g in z.groupby(GROUP):
        g = g.sort_values("day")
        a, b = g[g.hit], g[~g.hit]
        if len(a) and len(b) >= 5:
            dist = near(a, b)
            use = np.isfinite(dist).sum(axis=1) >= 5
            idx = np.argsort(dist[use], axis=1, kind="stable")[:, :5]
            links.extend(
                np.column_stack([a.index.to_numpy()[use], b.index.to_numpy()[idx]])
            )
        pos, neg = a[a.past > 0], a[a.past < 0]
        if len(pos) and len(neg):
            ok = np.isfinite(near(pos, neg)) & (
                abs(pos.t.to_numpy()[:, None] - neg.t.to_numpy()) >= 15
            )
            if ok.any():
                i, j = np.argwhere(ok)[0]
                opposites.append(
                    (
                        pos.day.iloc[i],
                        neg.day.iloc[j],
                        pos.code.iloc[i],
                        int(pos.index[i]),
                        int(neg.index[j]),
                    )
                )
    example = list(min(opposites)[3:]) if opposites else []
    return np.asarray(links, dtype=int).reshape(-1, 6), example


def pairs(z, links):
    a = z.iloc[links[:, 0]].reset_index(drop=True)
    a["row_id"] = links[:, 0]
    for i in range(1, 6):
        a["c" + str(i)] = links[:, i]
    for name in MEAS:
        ctrl = z[name].to_numpy()[links[:, 1:]].mean(axis=1)
        a["ctrl_" + name] = ctrl
        a["diff_" + name] = a[name] - ctrl
    return a


def spaced(a):
    last = {}
    keep = []
    for r in a.sort_values("day").itertuples():
        if r.t - last.get(r.code, -100) >= 15:
            keep.append(r.Index)
            last[r.code] = r.t
    return a.loc[keep]


def bootstrap(a):
    rng = np.random.default_rng(263)
    agg = a.groupby("code")[["diff_" + k for k in MEAS]]
    w = rng.multinomial(len(agg), np.full(len(agg), 1 / len(agg)), size=4999)
    num = w @ agg.sum().to_numpy()
    den = w @ agg.count().to_numpy()
    assert den.min() > 0
    return dict(zip(MEAS, np.quantile(num / den, [0.025, 0.975], axis=0).T.tolist()))


def summary(a, firm=False):
    result = {
        "n": len(a),
        "days": a.day.nunique(),
        "codes": a.code.nunique(),
        "follow": int(a.diff_later.count()),
    }
    for k in MEAS:
        cols = [k, "ctrl_" + k, "diff_" + k]
        good = a.loc[a[cols[2]].notna(), ["code"] + cols]
        if firm:
            good = good.groupby("code")[cols].mean()
        result[k] = good[cols].mean().tolist()
    return result


def report(z, meta):
    links, ex = match(z)
    a = pairs(z, links)
    assert a.row_id.nunique() == len(a)
    save(a, "pairs")
    controls, uses = np.unique(links[:, 1:], return_counts=True)
    meta.update(
        eligible=len(z),
        eligible_hits=int(z.hit.sum()),
        sample_codes=z.code.nunique(),
        unique_controls=len(controls),
        max_use=uses.max(),
        examples=z.iloc[ex].to_dict("records"),
        miss=int(a.status.eq(1).sum()),
        stuck=int(a.status.eq(2).sum()),
        raw=z.groupby("hit")[["up", "flat", "share"]].mean().to_dict("index"),
        up_n=int(a.up.sum()),
        flat_n=int(a.flat.sum()),
        later_up_n=int(a.loc[a.diff_later.notna(), "later"].sum()),
        interval=bootstrap(a),
    )
    for key, f in [
        ("all", a),
        ("early", a[a.year < 2021]),
        ("late", a[a.year >= 2021]),
        ("draw", a[a.layer == "draw"]),
        ("active", a[a.layer == "active"]),
        ("off", a[a.off]),
        ("spaced", spaced(a)),
    ]:
        meta[key] = summary(f)
    mat = links[a.diff_later.notna().to_numpy()]
    meta["supplement"] = {}
    for label, idx in [("hit", mat[:, 0]), ("control", mat[:, 1:].ravel())]:
        g = z.iloc[idx]
        meta["supplement"][label] = {
            "windows": len(g),
            "past_up": int(g.up.sum()),
            "both_up": int(g.joint.sum()),
        }
    meta["firm"] = summary(a, True)
    meta["years"] = {str(y): summary(g) for y, g in a.groupby("year")}
    return meta


def main():
    z, meta = panel()
    result = report(z, meta)
    (HERE / "results.json").write_text(
        json.dumps(
            result,
            default=lambda x: (
                x.strftime("%F") if isinstance(x, pd.Timestamp) else x.item()
            ),
            indent=2,
            allow_nan=False,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
