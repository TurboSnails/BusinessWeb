"""Replay the frozen trades, changing only exit proceeds and their timing."""

from hashlib import sha256

import numpy as np
import pandas as pd
from original343 import BOOKS, HERE, A, B, S, lib, read, save, write

# isort: split
from account import fee

MODES = {"base": ("base", 1, 1), "late": ("base", 2, 1), "stress": ("stress", 1, 2)}


def digest():
    files = (
        [
            HERE / f
            for f in [
                "PLAN.md",
                "original343.py",
                "exit343.py",
                "inventory.csv.gz",
                "original.csv.gz",
            ]
        ]
        + [S / f for f in ["roster.csv", "book242.py", "run242.py", "results.json"]]
        + [B / "events.csv.gz", B / "results.json", A / "events.csv.gz", *lib.PATHS[1:]]
    )
    return sha256(b"".join(path.read_bytes() for path in files)).hexdigest()


def signals(m):
    a = pd.read_csv(
        A / "events.csv.gz",
        usecols=["id", "t", "j", "day", "code", "kind", "V"],
        dtype={"code": str, "id": str},
    )
    assert not a.duplicated(["t", "j"]).any()
    assert (m.days[a.t] == pd.to_datetime(a.day)).all() and (
        m.codes[a.j] == a.code
    ).all()
    return {(r.t, r.j): r for r in a.itertuples()}


def riskset(b, ann):
    positions = {}
    hits = {}
    for r in b.itertuples():
        seen = set()
        for t in range(r.i, r.i + 9):
            a = ann.get((t, r.j))
            if a is None:
                positions.setdefault(t, []).append(r)
            elif a.kind not in seen:
                hits.setdefault(a.kind, []).append((a, r))
                seen.add(a.kind)
    return positions, hits


def value(m, r, o, slip):
    proceeds = r.units * m.o[o, r.j]
    return proceeds * (1 - slip * m.slip[o, r.j]) - fee(proceeds, m.rs[o])


def move(m, r, t, lag, slip):
    assert r.i <= t <= r.i + 8
    o = m.next_sell[t + lag, r.j]
    assert t < o <= r.o and m.next_sell[r.i + 10, r.j] == r.o
    return int(o), value(m, r, o, slip) - r.received if o < r.o else 0.0


def process(m, positions, hits, lag, slip):
    rows = []
    peers = []
    for a, r in hits:
        t = a.t
        o, gain = move(m, r, t, lag, slip)
        controls = sorted(positions.get(t, []), key=lambda p: (abs(p.i - r.i), p.code))[
            :5
        ]
        diffs = []
        for c in controls:
            when, v = move(m, c, t, lag, slip)
            diffs.append(v / c.paid)
            peers.append([a.id, c.code, c.buy, c.sold, c.paid, c.received, when, v])
        first = t + lag
        blocked = "open" if o == first else "limit" if m.buy[first, r.j] else "inactive"
        rows.append(
            [
                a.id,
                a.day,
                r.code,
                r.j,
                t,
                r.i,
                r.o,
                o,
                r.buy,
                r.sold,
                str(m.days[o].date()),
                r.paid,
                r.received,
                gain,
                blocked,
                a.V,
                m.explore[r.j],
                len(controls),
                gain - r.paid * np.mean(diffs) if controls else np.nan,
            ]
        )
    return (
        pd.DataFrame(
            rows,
            columns=[
                "id",
                "day",
                "code",
                "j",
                "t",
                "i",
                "o",
                "exit",
                "buy",
                "sold",
                "early",
                "paid",
                "received",
                "gain",
                "first",
                "V",
                "split",
                "peers",
                "edge",
            ],
        ).sort_values(["day", "code"]),
        pd.DataFrame(
            peers,
            columns=["id", "code", "buy", "sold", "paid", "received", "exit", "gain"],
        ),
    )


def revalue(m, path, b, changed):
    start = m.days.get_loc(path.day.iloc[0])
    cash = np.zeros(len(path))
    marks = np.zeros(len(path))
    for r in changed.itertuples():
        cash[r.exit - start] += r.received + r.gain
        cash[r.o - start] -= r.received
        marks[r.exit - start : r.o - start] -= (
            b[r.i, r.j] * m.close_ff[r.exit : r.o, r.j]
        )
    q = path.copy()
    q["cash2"] = q.cash + cash.cumsum()
    q["nav2"] = q.cash2 + q.exposure + marks
    return q


def downside(nav):
    return (nav / nav.cummax() - 1).min()


def estimate(m, frame, days):
    d = frame.groupby("day").gain.sum()
    pairs = frame[frame.peers > 0]
    out = {}
    for key, s in [("direct", d), ("pair", pairs.groupby("day").edge.sum())]:
        s.index = pd.to_datetime(s.index)
        assert s.index.isin(days).all()
        z = s.reindex(days, fill_value=0.0)
        out[key] = lib.boot(z, pd.Series(1.0, index=days), days, 10)
        out[key]["sum"] = z.sum()
    out["p"] = max(
        1.0 if out[k]["p_boot"] is None else out[k]["p_boot"]
        for k in ("direct", "pair")
    )
    out["robust"] = {
        "pre": d[d.index.year < 2021].sum(),
        "post": d[d.index.year >= 2021].sum(),
        "non15": d[d.index.year != 2015].sum(),
        "drop10": d.sort_values().iloc[:-10].sum(),
        "explore": frame.loc[frame.split, "gain"].sum(),
        "validate": frame.loc[~frame.split, "gain"].sum(),
    }
    out["matched"] = len(pairs)
    out["both_days"] = pairs.day.nunique()
    out["annual"] = d.groupby(d.index.year).sum().to_dict()
    return out


def ledger(m, path, inventory, rows, lag):
    b = {(r.i, r.j): r.units for r in inventory.itertuples()}
    line = revalue(m, path, b, rows[rows.exit < rows.o])
    available = line.cash2.shift(1, fill_value=1e6) - line.day.map(
        inventory.groupby("buy").paid.sum()
    ).fillna(0.0)
    assert abs(line.nav2.iloc[-1] - line.nav.iloc[-1] - rows.gain.sum()) < 1e-5
    assert np.allclose(line.cash2.iloc[-1], line.nav2.iloc[-1], rtol=0, atol=1e-6)
    meta = {
        "trades": len(inventory),
        "hits": len(rows),
        "advanced": int((rows.exit < rows.o).sum()),
        "days": rows.loc[rows.exit < rows.o, "day"].nunique(),
        "blocked": int((rows.exit > rows.t + lag).sum()),
        "lower": int((rows["first"] == "limit").sum()),
        "avoided": rows.gain.clip(lower=0).sum(),
        "missed": -rows.gain.clip(upper=0).sum(),
        "worst": rows.gain.min(),
        "gain": rows.gain.sum(),
        "old": line.nav.iloc[-1],
        "end": line.nav2.iloc[-1],
        "dd": downside(line.nav2),
        "dd0": downside(line.nav),
        "cashFloor": available.min(),
        "savedDays": int((rows.o - rows.exit).sum()),
        "pattern": {"n": int(rows.V.sum()), "gain": rows.loc[rows.V, "gain"].sum()},
    }
    return meta, line[["day", "cash2", "nav2"]]


def screen(r):
    ref = r["base"]
    return bool(
        ref["days"] >= 100
        and r["matched"] >= 0.8 * ref["hits"]
        and ref["gain"] >= 5e4
        and all(
            (r[k]["t_hac"] or 0) >= 3 and r[k]["sum"] > 0 for k in ("direct", "pair")
        )
        and r["holm"] <= 0.05
        and min(r["robust"].values()) > 0
        and all(
            r[k]["gain"] > 0
            and r[k]["dd"] >= r[k]["dd0"]
            and r[k]["cashFloor"] >= -1e-6
            for k in MODES
        )
    )


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    days = m.days[(m.days >= "2011-01-01") & (m.days <= "2023-07-31")]
    ann = signals(m)
    inventory = read("inventory")
    paths = read("original")
    records = []
    checks = []
    lines = []
    tests = {}
    for book in BOOKS:
        for mode, (src, lag, slip) in MODES.items():
            b = inventory[(inventory.book == book) & (inventory["mode"] == src)]
            path = paths[(paths.book == book) & (paths["mode"] == src)].reset_index(
                drop=True
            )
            assert all(
                abs(value(m, r, r.o, slip) - r.received) < 1e-6 for r in b.itertuples()
            )
            positions, hits = riskset(b, ann)
            for kind, suffix in [("U", "P"), ("D", "M")]:
                k = book + suffix
                r = tests.setdefault(k, {})
                rows, peers = process(m, positions, hits[kind], lag, slip)
                r[mode], line = ledger(m, path, b, rows, lag)
                if mode == "base":
                    r.update(estimate(m, rows, days))
                    checks.append(peers.assign(rule=k))
                records.append(rows.assign(rule=k, mode=mode))
                lines.append(line.assign(rule=k, mode=mode))
    for k, p in lib.holm({k: r["p"] for k, r in tests.items()}).items():
        r = tests[k]
        r["holm"] = p
        r["watch"] = screen(r)
        print(
            k,
            r["base"]["hits"],
            round(r["base"]["gain"]),
            round(r["pair"]["sum"]),
            r["holm"],
            r["watch"],
        )
    base = pd.concat(records, ignore_index=True)
    save("decisions", base)
    save("comparisons", pd.concat(checks, ignore_index=True))
    save("curves", pd.concat(lines, ignore_index=True))
    overlap = (
        base.loc[base["mode"] == "base"].groupby("id").size().value_counts().to_dict()
    )
    write(
        "results",
        {"hash": digest(), "days": len(days), "multiplicity": overlap, "tests": tests},
    )


if __name__ == "__main__":
    main()
