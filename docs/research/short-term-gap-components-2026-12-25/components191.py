"""Interpose other simultaneous earnings-related gaps between both L-183 groups."""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-gap-audit-2026-12-25"
sys.path.insert(0, str(OLD))
from audit183 import features, nearest
from scan import CUT, Market, report_features, store

NAMES = ["gap", "intra", "mom", "logcap"]


def original():
    x = pd.read_csv(OLD / "events.csv", dtype={"code": str}, float_precision="round_trip")
    assert len(x) == 1063 and not x.duplicated(["t", "j"]).any()
    return x


def pack(f):
    return (
        f.groupby(["t", "j"])
        .score.agg(["size", "count", "max"])
        .assign(scored=lambda g: (g["size"] == g["count"]) & (g["max"] <= 1))
        .reset_index()
    )


def financial(m, x):
    assert CUT <= pd.Timestamp("2023-11-01")
    raw = pd.read_parquet(
        store.market_dir("cn") / "fin_pit.parquet",
        filters=[("item", "==", "net_income_parent"), ("avail_date", "<", CUT)],
    )
    raw = (
        raw[raw.report_period.dt.is_quarter_end]
        .sort_values(["code", "report_period", "avail_date", "version"])
        .drop_duplicates(["code", "report_period"])
    )
    scored = report_features(raw).set_index(["code", "report_period"]).score
    f = raw[
        (~raw.is_restated)
        & (raw.doc_type == "periodic")
        & (raw.announce_rule != "statutory_deadline")
        & (raw.report_period < raw.announce_date)
        & (raw.announce_date <= pd.Timestamp("2023-08-15"))
    ].copy()
    f["t"] = m.days.searchsorted(f.announce_date)
    f["j"] = m.codes.get_indexer(f.code)
    f = f[(f.j >= 0) & f.t.isin(x.t) & (m.days.searchsorted(f.avail_date) <= f.t + 1)].copy()
    f["score"] = scored.reindex(pd.MultiIndex.from_frame(f[["code", "report_period"]])).to_numpy()
    f.loc[~np.isfinite(f.score), "score"] = np.nan
    a = x.assign(report_period=pd.to_datetime(x.report_period)).merge(
        f[["t", "j", "report_period", "score"]],
        on=["t", "j", "report_period"],
        how="left",
        validate="1:1",
    )
    assert (a.score > 1).all()
    return f


def build(m):
    x = original()
    assert (m.codes[x.j] == x.code).all() and (m.days[x.t] == pd.to_datetime(x.day)).all()
    f = financial(m, x)
    all_reports = pack(f)
    limits = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date", "code"],
        filters=[
            ("date", ">=", pd.Timestamp("2010-01-04")),
            ("date", "<", CUT),
            ("limit_up", "==", True),
        ],
    )
    lu = limits.groupby("date").code.agg(set).to_dict()
    groups = {t: z.set_index("j") for t, z in all_reports.groupby("t")}
    pairs = []
    for t, g in x.groupby("t"):
        y = groups[t]
        j = y.index.to_numpy()
        ok = m.pool[t, j] & ~np.isin(j, g.j) & ~m.codes[j].isin(lu.get(m.days[t], set()))
        j = j[ok]
        v = features(m, t, j)
        ok = (v[:, 0] >= 0.02) & (v[:, 1] >= 0) & np.isfinite(v).all(axis=1)
        j, v = j[ok], v[ok]
        for label in ["B", "S"]:
            ix = y.loc[j, "scored"].to_numpy() if label == "S" else np.ones(len(j), bool)
            jj, vv = j[ix], v[ix]
            if not len(jj):
                continue
            for key, r in zip(g.index, g[NAMES].to_numpy(), strict=True):
                for k in nearest(r, vv, jj):
                    pairs.append([label, key, t, jj[k], *vv[k]])
    u = pd.DataFrame(pairs, columns=["kind", "key", "t", "j", *NAMES])
    u["code"] = m.codes[u.j]
    assert not u.duplicated(["kind", "key", "j"]).any()
    assert (
        not pd.MultiIndex.from_frame(u[["t", "j"]]).isin(pd.MultiIndex.from_frame(x[["t", "j"]])).any()
    )
    z = f.merge(u[["t", "j"]].drop_duplicates(), on=["t", "j"], validate="m:1")
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z[
        ["code", "t", "j", "day", "buy", "announce_date", "avail_date", "report_period", "score"]
    ].sort_values(["day", "code", "report_period"]).to_csv(HERE / "reports.csv", index=False)
    print("reports", len(z), "keys", u.groupby("kind").key.nunique().to_dict(), flush=True)
    for delay in [0, 1]:
        t = u.t.to_numpy() + delay
        values = m.legs(t, u.j.to_numpy(), t + 11)
        assert np.isfinite(values).all() and not (values[-1] == 3).any()
        for col, arr in zip(["gross", "net", "stress", "status"], values, strict=True):
            u[col + str(delay)] = arr
    u.to_csv(HERE / "pairs.csv.gz", index=False, compression={"method": "gzip", "mtime": 0})
    (HERE / "days.json").write_text(json.dumps(m.days.strftime("%F").tolist()) + "\n")


if __name__ == "__main__":
    build(Market())
