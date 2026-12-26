"""Check signal transitions, nearest calendar matches, returns and cash settlement."""

from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP
from decimal import Decimal as D

import numpy as np
import pandas as pd

from attribution225 import data
from events225 import FUNDS, HERE, LAST, START, STOP, R, read, save, tapes


def verify_events():
    raw = read(R / "rates.json.gz")
    r = (
        pd.DataFrame(
            {k: {d: float(c) for d, _, c, *_ in v["rows"]} for k, v in raw.items()}
        )
        .sort_index()
        .loc[:LAST]
    )
    ds = r.index.tolist()
    ix = {k: i for i, k in enumerate(ds)}
    calendar = pd.Series(pd.to_datetime(ds), index=ds)
    month = calendar.dt.to_period("M")
    pos = calendar.groupby(month).cumcount()
    rev = calendar.groupby(month).cumcount(ascending=False)
    groups = calendar.dt.weekday + 7 * np.select(
        [pos.lt(5), rev.lt(5)], [1, 2], default=0
    )
    e = pd.read_csv(HERE / "events.csv.gz", float_precision="round_trip")
    bench = (
        pd.read_csv(R / "overnight.csv.gz")
        .query("market=='H'")
        .set_index("day")
        .close.to_dict()
    )
    info = {}
    aux = read(HERE / "secondary.json.gz")
    for code in FUNDS:
        q, div = tapes(code)
        alt = aux[code]["quotes"]
        ordered = sorted(alt)
        assert set(ordered) == {d for d in q if ordered[0] <= d <= LAST}
        diffs = np.array([[a[0] != q[d][0], a[1] != q[d][1]] for d, a in alt.items()])
        info[code] = {
            "n": len(alt),
            "open_close": diffs.sum(axis=0).tolist(),
            "volume_factor": float(np.median([a[2] / q[d][4] for d, a in alt.items()])),
        }
    for (rule, case), block in e.groupby(["rule", "case"]):
        code = rule[1:]
        q, div = tapes(code)
        alt = aux[code]["quotes"]
        px = "sina_" if case == "sina" else "em_"
        state = (r[px + "H1"] > r[px + "H7"]) & (r[px + "S1"] > r[px + "S7"])
        change = state.astype(int).diff().loc[START:STOP]
        assert (
            list(change.index[change.eq(1 if rule[0] == "S" else -1)])
            == block.signal.tolist()
        )
        controls = defaultdict(list)
        for t in change.index[change.eq(0)]:
            controls[groups[t]].append(ix[t])
        fee = 0.0006 if case == "double" else 0.0003

        def check(j, case=case, q=q, div=div, fee=fee, alt=alt):
            a = j + 1 + (case == "late")
            b = a + 5
            prior = next(q[d][1] for d in reversed(ds[:a]) if d in q)
            limit = int((prior - div.get(ds[a], 0)) * 1020 + 1e-7) / 1000
            if ds[a] not in q or q[ds[a]][0] > limit:
                return 0.0, 0.0, b, 0.0
            while ds[b] not in q or q[ds[b]][0] <= 0.905 * (
                next(q[d][1] for d in reversed(ds[:b]) if d in q) - div.get(ds[b], 0)
            ):
                b += 1
            income = sum(v for d, v in div.items() if ds[a] < d <= ds[b])

            def gain(tape, bps):
                return (tape[ds[b]][0] * (1 - bps) + income) / (
                    tape[ds[a]][0] * (1 + bps)
                ) - 1

            return gain(q, fee), gain(q, 0), b, gain(alt, fee)

        delta = []
        for t in block.itertuples():
            i = ix[t.signal]
            a = ix[t.entry]
            assert a == i + 1 + (case == "late")
            goal, gross, b, other = check(i)
            delta.append(other - goal)
            assert (
                ds[b] == t.end
                and abs(goal - t.net) < 1e-11
                and abs(gross - t.gross) < 1e-11
            )
            assert abs(t.A - sum(bench[d] for d in ds[a:b]) / 1e7) < 1e-11
            matches = []
            for step in [-1, 1]:
                cand = next(
                    (
                        i + step * n
                        for n in range(7, 127)
                        if i + step * n in controls[groups[t.signal]]
                    ),
                    None,
                )
                if cand is not None:
                    matches.append(cand)
            assert "|".join(ds[j] for j in matches) == t.dates
            assert abs(t.B - np.mean([check(j)[1] for j in matches])) < 1e-11
            assert abs(t.B_net - np.mean([check(j)[0] for j in matches])) < 1e-11
        info[rule + "_" + case] = {
            "n": len(block),
            "alt_open_move": np.mean(delta),
            "changed": int(np.sum(np.abs(delta) > 1e-10)),
        }
    return info


def verify_cash():
    orders, daily = data()
    original = {}
    for src in ["", "later_"]:
        raw = read(
            HERE.parent / "short-term-newcb-2026-12-25" / (src + "quotes.json.gz")
        )
        for k, rows in raw.items():
            original.setdefault(k, {}).update(
                {d: (o, c) for d, o, c, v in rows if min(o, c, v) > 0}
            )
    debt = {k: tapes(k) for k in FUNDS}
    rates = {d: D(c) for d, _, c, *_ in read(R / "rates.json.gz")["em_H1"]["rows"]}
    checked = {}
    for name, d in daily.groupby("book"):
        ds = d.day.tolist()
        {k: i for i, k in enumerate(ds)}
        known = orders[orders.book == name]
        byday = defaultdict(list)
        for a in known.itertuples():
            byday[a.entry].append(a)
        cash = 1e6
        outstanding = {}
        due = defaultdict(float)
        earned = 0.0
        peakerr = 0.0
        for i, z in enumerate(d.itertuples()):
            today = byday[z.day]
            pledged = 0
            unique = set()
            first = cash

            def keyof(a):
                return a.code if a.leg != "G" else "gov"

            for a in today:
                k = keyof(a)
                if a.leg != "G":
                    if k in unique:
                        assert a.status == "same_open"
                    elif k in outstanding:
                        assert a.status == (
                            "handoff" if outstanding[k][0].end == z.day else "held"
                        )
                    elif first - pledged < 1e5:
                        assert a.status == "cash"
                    else:
                        assert a.status in ("fill", "no_fill")
                        unique.add(k)
                        pledged += 1e5
                else:
                    if k in outstanding:
                        assert a.status == "busy"
                    elif first - pledged < 2e5:
                        assert a.status == "cash"
                    else:
                        assert a.status in ("fill", "no_fill")
                if a.status != "fill":
                    continue
                if k == "gov":
                    q, div = debt[a.code]
                    fee = 0.0006 if name.endswith("_double") else 0.0003
                    cap = (
                        int((q[ds[i - 1]][1] - div.get(z.day, 0)) * 1020 + 1e-7) / 1000
                    )
                    assert (
                        a.qty == 100 * int(2000 / (cap * (1 + fee)))
                        and q[z.day][0] <= cap
                    )
                else:
                    q = original[k]
                    div = {}
                    fee = 0.0015
                assert abs(q[z.day][0] * (1 + fee) * a.qty - a.paid) < 1e-6
                outstanding[k] = (a, q, div, fee)
                cash -= a.paid
            step = 100000 if z.day < "2022-05-16" else 1000
            lot = max(0, int((cash - 100) // step)) * step if i + 2 < len(ds) else 0
            assert lot == z.repo and cash >= -1e-5
            if lot:
                span = (
                    date.fromisoformat(ds[i + 2]) - date.fromisoformat(ds[i + 1])
                ).days
                value = (lot * rates[z.day] * span / 36500).quantize(
                    D(".01"), rounding=ROUND_HALF_UP
                )
                due[i + 2] = float(value) - lot * 0.00001
            earned += due[i]
            marked = 0
            for k, (a, q, div, fee) in list(outstanding.items()):
                accrued = sum(v for u, v in div.items() if a.entry < u <= z.day)
                if z.day == a.end:
                    receipt = (q[z.day][0] * (1 - fee) + accrued) * a.qty
                    assert abs(receipt - a.paid - a.pnl) < 1e-6
                    cash += receipt
                    del outstanding[k]
                else:
                    j = i
                    while ds[j] not in q:
                        j -= 1
                    marked += (q[ds[j]][1] + accrued) * a.qty
            peakerr = max(
                peakerr,
                abs(z.cash - cash),
                abs(z.income - due[i]),
                abs(cash + earned + marked - z.nav),
            )
        assert not outstanding and peakerr < 1e-5
        checked[name] = {
            "peakerr": peakerr,
            "days": len(ds),
            "orders": len(known),
            "number": known.status.eq("fill").sum(),
        }
    return checked


if __name__ == "__main__":
    results = {"prices": verify_events(), "books": verify_cash()}
    print(
        sum(x["number"] for x in results["books"].values()),
        max(x["peakerr"] for x in results["books"].values()),
    )
    save("verify.json", results)
