"""L-226. Distinguish information known at last close from a failed opening bid."""

import gzip
import json
import math
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
F = ROOT.parent / "short-term-funding-2026-12-26"
sys.path.insert(0, str(F))
from account225 import (
    ACCOUNT,
    STOP,
    C,
    allocate,
    inputs,
    interest,
    rate_data,
    signals,
    tapes,
    trade,
)
from book223 import OLD
from book223 import ROOT as X
from compare223 import quotes


def save(name, obj):
    (ROOT / name).write_text(
        json.dumps(obj, indent=2, allow_nan=False, default=lambda x: x.item()) + "\n"
    )


def table(name, frames):
    (ROOT / name).write_bytes(
        gzip.compress(pd.concat(frames).to_csv(index=False).encode(), mtime=0)
    )


def cap_n(first, second, prev, entry):
    # Convert archived close to integer mills before applying either percentage.
    a = round(first * 1000)
    cap = a * 105 // 100
    if second is None:
        return None, "missing"
    b = round(second * 1000)
    if prev >= "2022-08-01" and b >= (12 * a + 5) // 10:
        return None, "limit"
    if b > cap:
        return None, "over"
    if entry >= "2022-08-01":
        cap = min(cap, (12 * b + 5) // 10)
    return cap / 1000, "ok"


def source():
    rows, _ = inputs()
    hist = quotes()
    cal = sorted(
        {
            d
            for name in ("calendar.json", "later_calendar.json")
            for d in json.loads((OLD / name).read_text())
        }
    )
    ix = {d: i for i, d in enumerate(cal)}
    result = []
    for r in rows:
        if r["entry"] < ACCOUNT:
            continue
        rec = {k: r[k] for k in ("code", "leg", "entry", "size")}
        if r["leg"] == "N":
            i = ix[r["entry"]]
            first, prev, entry = cal[i - 2 : i + 1]
            assert first == r["date"]
            q = hist[r["code"]]
            a = q[first][1]
            b = q.get(prev, (None, None))[1]
            cap, reason = cap_n(a, b, prev, entry)
            rec.update(first=a, second=b, prev=prev)
            op = q.get(entry, (None, None))[0]
            fills = (
                cap is not None
                and op is not None
                and op <= cap
                and (
                    entry < "2022-08-01"
                    or round(op * 1000) < (round(b * 1000) * 12 + 5) // 10
                )
            )
            assert fills == ("buy" in r), (r, rec)
            if fills:
                assert cap == r["cap"] and op == r["buy"]
        else:
            cap, reason = r["cap"], "ok"
        rec.update(cap=cap, reason=reason)
        if "buy" in r:
            rec.update({k: r[k] for k in ("buy", "sell", "marks", "end")})
        result.append(rec)
    assert len(result) == 1268
    return sorted(
        result, key=lambda t: (t["entry"], -t["size"], t["code"], t["leg"] != "N")
    )


def government(days, rates, key):
    q, div = tapes(key[1:])
    for i, (d, s) in enumerate(zip(days, signals(days, rates, "em"))):
        if ACCOUNT <= d <= STOP and s[0] == key[0]:
            r = trade(days, q, div, i + 1, 0.0003)
            yield dict(r, code=key[1:], leg="G", reason="ok", signal=d)


def prepare(ds, rows, bp):
    ix = {d: i for i, d in enumerate(ds)}
    groups = defaultdict(list)
    for item in rows:
        if item["entry"] not in ix:
            continue
        r = item.copy()
        i = ix[r["entry"]]
        groups[i].append(r)
        gov = r["leg"] == "G"
        lot, budget, fee = (100, 200000, 0.0003) if gov else (10, 100000, bp / 10000)
        if r["reason"] != "ok":
            assert "buy" not in r
            continue
        qty = lot * math.floor((budget / lot) / (r["cap"] * (1 + fee)))
        ceiling = qty * r["cap"] * (1 + fee)
        assert 0 < ceiling <= budget
        r.update(ceiling=ceiling, qty=qty)
        if "buy" in r:
            paid = qty * r["buy"] * (1 + fee)
            returned = qty * (r["sell"] * (1 - fee) + r.get("div", 0))
            j = ix[r["end"]]
            assert 0 < paid <= ceiling and len(r["marks"]) == j - i and j > i
            r.update(paid=paid, returned=returned, j=j)
    return groups


def reserve(batch, policy, i, busy, balance):
    # No change in cash or ownership while submitting orders.
    seen = set()
    for r in batch:
        k = r["code"]
        left = balance
        amount = 0
        if policy != "A" and r["reason"] != "ok":
            status = "prior"
        elif policy == "D" and "buy" not in r:
            status = "oracle"
        elif k in seen:
            status = "same_open"
        elif busy.get(k, -1) >= i:
            status = "held" if busy[k] > i else "handoff"
        else:
            need = (
                200000
                if r["leg"] == "G"
                else (r["ceiling"] if policy in ("C", "D") else 100000)
            )
            if balance < need:
                status = "cash"
            else:
                balance -= need
                amount = need
                seen.add(k)
                status = "sent"
        yield r, status, left, amount


def replay(ds, rates, groups, policy):
    cash = 1e6
    busy = {}
    sale = np.zeros(len(ds))
    marks = np.zeros((2, len(ds)))
    income = np.zeros(len(ds))
    daily = []
    journal = []
    coupon = 0.0
    for i, d in enumerate(ds):
        orders = list(reserve(groups.get(i, ()), policy, i, busy, cash))
        for r, status, left, amount in orders:
            row = {
                k: r[k]
                for k in (
                    "entry",
                    "code",
                    "leg",
                    "size",
                    "prev",
                    "first",
                    "second",
                    "reason",
                    "cap",
                    "ceiling",
                    "signal",
                )
                if k in r
            }
            journal.append(row)
            row.update(left=left, reserved=amount, status=status)
            if status != "sent":
                continue
            if "buy" not in r:
                row.update(status="no_fill")
                continue
            j = r["j"]
            busy[r["code"]] = j
            cash -= r["paid"]
            sale[j] += r["returned"]
            marks[int(r["leg"] == "G"), i:j] += r["qty"] * np.asarray(r["marks"])
            row.update(
                status="fill",
                end=r["end"],
                qty=r["qty"],
                paid=r["paid"],
                pnl=r["returned"] - r["paid"],
            )
        assert cash >= -1e-6
        principal = 0
        if i + 2 < len(ds):
            principal = allocate(cash, d)
            span = (date.fromisoformat(ds[i + 2]) - date.fromisoformat(ds[i + 1])).days
            income[i + 2] = interest(rates["em_H1"][d], span, principal) / 100
        free = cash
        cash += sale[i]
        coupon += income[i]
        daily.append(
            [
                d,
                free,
                cash,
                *marks[:, i],
                principal,
                income[i],
                cash + marks[:, i].sum() + coupon,
            ]
        )
    f = pd.DataFrame(journal)
    h = pd.DataFrame(
        daily, columns=["day", "free", "cash", "cb", "gov", "repo", "income", "nav"]
    )
    assert marks[:, -1].sum() == 0 and abs(cash - 1e6 - f.pnl.sum()) < 1e-5
    return f, h


def stats(f, h):
    eq = np.r_[1e6, h.nav.values]
    years = (
        date.fromisoformat(h.day.iloc[-1]) - date.fromisoformat(h.day.iloc[0])
    ).days / 365.25
    return {
        "profit": eq[-1] - 1e6,
        "cagr": (eq[-1] / 1e6) ** (1 / years) - 1,
        "dd": (eq / np.maximum.accumulate(eq) - 1).min(),
        "counts": f.status.value_counts().to_dict(),
        "cb": f.loc[f.leg != "G", "pnl"].sum(),
        "gov": f.loc[f.leg == "G", "pnl"].sum(),
        "repo": h.income.sum(),
        "annual": pd.Series(np.diff(eq)).groupby(h.day.str[:4]).sum().to_dict(),
    }


def changes(f, ref):
    def labels(frame):
        return frame[frame.leg != "G"].set_index(["entry", "code", "leg"])[
            ["status", "pnl"]
        ]

    z = labels(ref).join(labels(f), lsuffix="_ref")
    z = z[z.status.eq("fill") != z.status_ref.eq("fill")].copy()
    z["delta"] = z.pnl.fillna(0) - z.pnl_ref.fillna(0)
    return z.reset_index()


def check(h, ref, cols):
    assert ref.day.tolist() == h.day.tolist()
    err = np.max(abs(h[cols].to_numpy() - ref[cols].to_numpy()))
    assert err < 1e-5, err
    return err


def main():
    rows = source()
    days, rates = rate_data()
    refs = [
        pd.read_csv(p, float_precision="round_trip")
        for p in (C / "balances.csv.gz", X / "daily.csv.gz", F / "daily.csv.gz")
    ]
    ref224, ref223, ref225 = refs
    overlays = {
        k: list(government(days, rates, k))
        for k in ("S511010", "S511260", "R511010", "R511260")
    }
    orders, daily, bridge = [], [], []
    out = {}

    def log(name, f, h, base=None):
        m = stats(f, h)
        orders.append(f.assign(book=name))
        daily.append(h.assign(book=name))
        out[name] = m
        if base:
            z = changes(f, base[0])
            bridge.append(z.assign(book=name, reference=base[1]))
            b = out[base[1]]
            m.update(
                reference=base[1],
                delta=m["profit"] - b["profit"],
                added=int(z.status.eq("fill").sum()),
                removed=int(z.status_ref.eq("fill").sum()),
                cb_delta=z.delta.sum(),
                repo_delta=m["repo"] - b["repo"],
                dd_delta=m["dd"] - b["dd"],
            )
            assert abs(m["delta"] - m["cb_delta"] - m["repo_delta"] - m["gov"]) < 1e-5
        return m

    for label, start in [("all", ACCOUNT), ("recent", "2024-01-01")]:
        ds = [d for d in days if d >= start]
        for bp in [15, 30, 50]:
            tag = f"{label}_{bp}_"
            groups = prepare(ds, rows, bp)
            last = None
            for policy in "ABCD":
                name = tag + policy
                f, h = replay(ds, rates, groups, policy)
                m = log(name, f, h, last)
                last = (f, name)
                if policy == "A":
                    k = tag + "NM"
                    prev = ref223[ref223.book == k].rename(columns={"value": "cb"})
                    m["err223"] = check(h, prev, ["cb", "cash"])
                    if label == "all":
                        prev = ref224[ref224.book == k].rename(
                            columns={"principal": "repo", "interest_nav": "equity"}
                        )
                        m["err224"] = check(
                            h.assign(equity=h.nav), prev, ["free", "repo", "equity"]
                        )
                if label == "all" and bp == 15 and policy != "D":
                    for key, extra in overlays.items():
                        g, a = replay(ds, rates, prepare(ds, rows + extra, bp), policy)
                        u = log(name + "_" + key, g, a, last)
                        if policy == "A":
                            u["err225"] = check(
                                a,
                                ref225[ref225.book == "joint_" + key + "_base"],
                                list(a.columns[1:]),
                            )
                print(name, m["counts"], round(m["profit"]), round(m["dd"] * 100, 3))
    save("results.json", out)
    table("orders.csv.gz", orders)
    table("daily.csv.gz", daily)
    table("changes.csv.gz", bridge)


if __name__ == "__main__":
    main()
