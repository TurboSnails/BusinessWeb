"""Morning-only ranking followed by optional afternoon confirmation."""

import sys
from fractions import Fraction
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-absorption-2026-12-25"
sys.path.insert(0, str(PREV))
import data204
import stats204  # noqa: F401
import trade204  # noqa: F401

CODES = data204.CODES
HOURS = data204.HOURS
RULES = ["E", "W", "R", "F", "RF", "N"]
EARLY = HERE / "early.npz"
PANEL = HERE / "panel.csv.gz"
daily = data204.daily
read = data204.read
write = data204.write


def segment(a):
    ok = data204.good(a)
    pairs = ok[:, 1:] & ok[:, :-1]
    diff = np.diff(a[:, :, 3], axis=1)
    up = pairs & (diff > 0)
    down = pairs & (diff < 0)
    amt = a[:, 1:, 5]
    count = pairs.sum(1)
    eligible = (
        ok[:, 0]
        & ok[:, -1]
        & (count * 5 >= 4 * (a.shape[1] - 1))
        & (up.sum(1) >= 5)
        & (down.sum(1) >= 5)
    )
    return pd.DataFrame(
        {
            "valid": eligible,
            "pairs": count,
            "p0": a[:, 0, 3],
            "p1": a[:, -1, 3],
            "vu": (up * amt).sum(1),
            "vd": (down * amt).sum(1),
            "nu": up.sum(1),
            "nd": down.sum(1),
        }
    )


def capture():
    ds, _, _ = daily()
    early = {}
    frames = []
    for k in CODES:
        start, a = data204.source(k, ds)
        x = segment(a[:, 5:121])
        y = segment(a[:, 120:211])
        early[k] = a[:, 126:146]
        x.loc[: start + 19, "valid"] = False
        if k == "510500":
            x.loc[ds.index("2022-08-26"), "valid"] = False
        frame = pd.concat([x.add_prefix("am_"), y.add_prefix("pm_")], axis=1)
        frame["asset"] = k
        frame["date"] = ds
        frames.append(frame.iloc[start:])
    np.savez_compressed(EARLY, **early)
    pd.concat(frames).to_csv(
        PANEL, index=False, compression={"method": "gzip", "mtime": 0}
    )


def pick(rows):
    ordered = sorted((Fraction(r.am_p1, r.am_p0), r.asset) for r in rows if r.am_valid)
    if len(ordered) < 3 or ordered[0][0] >= 1:
        return None
    weak, k = ordered[0]
    others = sum(p for p, _ in ordered[1:]) / (len(ordered) - 1)
    return (
        k,
        weak <= Fraction(99, 100) and others - weak >= Fraction(1, 200),
        float(weak - 1),
        float(others - 1),
    )


def confirm(r):
    if not r.pm_valid:
        return []
    up = r.pm_p1 > r.am_p1
    fade = int(r.pm_vd) * int(r.am_vu) < int(r.am_vd) * int(r.pm_vu)
    return (
        ["W"]
        + (["R"] if up else [])
        + (["F"] if fade else [])
        + (["RF"] if up and fade else [])
        + (["N"] if not up and not fade else [])
    )


def signals():
    t = pd.read_csv(PANEL, dtype={"asset": str})
    days = daily()[0]
    chosen = {}
    for d, g in t[t.date.lt(days[-5])].groupby("date"):
        rows = {r.asset: r for r in g.itertuples() if r.am_valid}
        sel = pick(rows.values())
        if sel is None:
            continue
        k, shock, move, peer = sel
        r = rows[k]
        flags = confirm(r)
        chosen[d] = {
            "asset": k,
            "shock": shock,
            "move": move,
            "peer": peer,
            "flags": ["E"] + flags,
            "am_pressure": r.am_vd / (r.am_vu + r.am_vd),
            "pm_pressure": r.pm_vd / (r.pm_vu + r.pm_vd) if flags else None,
            "bounce": r.pm_p1 / r.am_p1 - 1 if flags else None,
            "early": {s: z.am_p1 for s, z in rows.items()},
            "wait": {s: z.pm_p1 for s, z in rows.items() if z.pm_valid}
            if flags
            else {},
        }
    return chosen


if __name__ == "__main__":
    capture()
    chosen = signals()
    write(HERE / "signals.json.gz", chosen)
    for shock in (True, False):
        print(
            shock,
            {
                k: sum(r["shock"] == shock and k in r["flags"] for r in chosen.values())
                for k in RULES
            },
        )
