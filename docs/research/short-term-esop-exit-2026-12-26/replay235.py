"""Check timing, legs, filters, and match a separate group of P2 stocks."""

import sys
from bisect import bisect_right
from datetime import date

import numpy as np
import pandas as pd

from run235 import HERE, REFS, base, lib, save, write
from source235 import GROUPS, RULES, read, source

FORCED = HERE.parent / "short-term-forced-2026-12-26"
sys.path.insert(0, str(FORCED))
from replay233 import p2, trade


def reconstruct(m, v, s):
    calendar = list(m.days.date)
    codes = {x: i for i, x in enumerate(m.codes)}
    exclude = {}
    rows = []
    for r in source()[0]:
        code = r["stock"]
        if r["group"] not in GROUPS or code not in codes:
            continue
        j = codes[code]
        d = max(
            date.fromisoformat(r["stamp"][:10]),
            date.fromisoformat(r["path"].split("/")[1]),
        )
        t = bisect_right(calendar, d) - 1
        blocked = exclude.setdefault(t, set())
        if j in blocked:
            continue
        blocked.add(j)
        if not (
            m.pool[t, j]
            and np.isfinite(v[t, j])
            and np.isfinite(v[t - 1, j])
            and m.c[t - 1, j] > 0
        ):
            continue
        hit = p2(v[t - 10 : t + 1, j], s[t - 9 : t + 1, j])
        g = m.pool[t] & np.isfinite(v[t]) & np.isfinite(v[t - 1]) & (m.c[t - 1] > 0)
        ret = m.c[t, g] / m.c[t - 1, g] - 1
        quiet = (
            m.c[t, j] / m.c[t - 1, j] - 1 <= ret.mean() and m.amt[t, j] <= m.adv[t, j]
        )
        net, status = trade(m, t + 1, j)
        late, _ = trade(m, t + 2, j)
        row = {
            "id": r["id"],
            "buy": str(calendar[t + 1]),
            "net": net,
            "late_net": late,
            "status_replay": status,
            "p2": hit,
        }
        row.update(
            {k: r["group"] == stage for k, stage in zip("UWXA", GROUPS, strict=True)}
        )
        row.update(Q=row["A"] and quiet, V=row["A"] and hit)
        rows.append(row)
    return pd.DataFrame(rows).set_index("id"), exclude


def peer_table(m, v, s, f, exclude):
    peer = []
    for r in f[f.V].itertuples():
        t = r.t
        same = (
            m.pool[t]
            & np.isfinite(v[t])
            & np.isfinite(v[t - 1])
            & (m.c[t - 1] > 0)
            & (m.group[t] == m.group[t, r.j])
        )
        idx = np.array(
            [
                j
                for j in np.where(same)[0]
                if j not in exclude[t] and p2(v[t - 10 : t + 1, j], s[t - 9 : t + 1, j])
            ],
            dtype=int,
        )
        gross, net, _, _ = m.legs(t, idx, t + 11)
        peer.append(
            {
                "id": r.id,
                "buy": r.buy,
                "net": r.net,
                "n": len(idx),
                "control": gross.mean() if len(idx) >= 5 else None,
                "paid": net.mean() if len(idx) >= 5 else None,
            }
        )
    p = pd.DataFrame(peer)
    save("peers.csv.gz", p)
    y = p.dropna().groupby("buy")[["net", "control", "paid"]].mean()
    return {
        "n": len(p.dropna()),
        "dates": len(y),
        **y.mean().to_dict(),
        "diff": (y.net - y.control).mean(),
        "both": (y.net - y.paid).mean(),
    }


def frame(name):
    return pd.read_csv(
        HERE / name, dtype={"code": str, "id": str}, float_precision="round_trip"
    )


def reconcile(e):
    stats = read(HERE / "results.json")["tests"]
    orders = frame("orders.csv.gz")
    curves = frame("curves.csv.gz")
    for k in RULES:
        r = stats[k]
        z = e[e[k]].dropna(subset=REFS)
        daily = z.groupby("buy")[["net", *REFS]].mean()
        assert len(z) == r["matched"] and len(daily) == r["dates"]
        for col in ["net", *REFS]:
            x = r[col] if col == "net" else r[col]["mean"]
            assert abs(daily[col].mean() - x) < 1e-12
        for delay, name in enumerate(["account", "late_account"]):
            a = r[name]
            t = orders[(orders.rule == k) & (orders.delay == delay)]
            c = curves[(curves.rule == k) & (curves.delay == delay)]
            assert len(t) == a["counts"]["buys"] and not a["end_positions"]
            assert abs(t.pnl.sum() - a["net_profit"]) < 1e-6
            assert abs(c.nav.iloc[-1] - a["nav"]) < 1e-6
            assert abs((c.nav / c.nav.cummax() - 1).min() - a["maxdd"]) < 1e-10


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    e = frame("events.csv.gz")
    reconcile(e)
    m = lib.Market()
    v, s = base.raw_tape(m)
    rep, exclude = reconstruct(m, v, s)
    x = e.set_index("id").sort_index()
    rep = rep.sort_index()
    pd.testing.assert_index_equal(x.index, rep.index)
    for col in ["buy", "p2", *RULES]:
        np.testing.assert_array_equal(x[col], rep[col])
    errors = {k: (x[k] - rep[k]).abs().max() for k in ("net", "late_net")}
    assert max(errors.values()) < 1e-10
    summary = {
        "events": len(x),
        "max_error": errors,
        "status": rep.status_replay.value_counts().to_dict(),
        "same_pattern": peer_table(m, v, s, e, exclude),
    }
    write("replay.json", summary)
    print(summary)


if __name__ == "__main__":
    main()
