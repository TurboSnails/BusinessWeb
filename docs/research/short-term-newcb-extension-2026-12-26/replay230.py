"""Extend frozen L-196 and L-207 trades with L-223 cash allocation and mark open positions."""

import csv
import gzip
import json
import math
import sys
from collections import Counter, defaultdict
from datetime import date
from statistics import mean

from fetch230 import CUT, HERE

PREV = HERE.parent / "short-term-cb-index-2026-12-25"
sys.path.insert(0, str(PREV))
# isort: split
import events207 as monthly
from events207 import m

AFTER = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04"]
BASE = "127116"


def read():
    return json.loads(gzip.decompress((HERE / "inputs.json.gz").read_bytes()))


def prep(src):
    prices = src["prices"]
    ds = [d for d, o, c, v in prices["511380"]["days"] if min(o, c, v) > 0]
    assert (
        ds
        == sorted(set(ds))
        == [d for d, o, c, v in prices["510300"]["days"] if min(o, c, v) > 0]
    )
    assert ds[-1] == CUT
    etf = {d: o for d, o, *_ in prices["511380"]["days"]}
    with (HERE.parent / "short-term-cb-book-2026-12-25/511380.csv").open() as f:
        old = {r["date"]: float(r["open"]) for r in csv.DictReader(f)}
    common = sorted(set(old) & set(etf))
    audit = {
        "etf_days": len(common),
        "etf_diffs": [d for d in common if etf[d] != old[d]],
    }
    snap = m.read(m.SNAP)
    old_issues = {
        r["SECURITY_CODE"]: r
        for r in snap["cb_list"]
        if r["LISTING_DATE"]
        and "2026-10" <= r["LISTING_DATE"][:10] <= snap["dates"][-1]
        and not r["SECURITY_CODE"].startswith("404")
    }
    old_quotes = m.read(m.OLD / "later_quotes.json.gz")
    info = {}
    quotes = {}
    em = {}
    overlap = 0
    diffs = []
    for k, row in src["issues"].items():
        if k not in prices:
            assert (date(2026, 10, 23) - date.fromisoformat(row["issue"])).days > 270
            continue
        info[k] = row
        quotes[k] = {
            d: (o, c, v) for d, o, c, v in prices[k]["days"] if min(o, c, v) > 0
        }
        em[k] = {
            d: (p, 100 * p / (100 + r))
            for d, p, r, _ in prices[k]["em"]
            if p and p > 0 and r is not None and r > -100
        }
        if k in old_issues:
            assert (
                row["size"] == old_issues[k]["ACTUAL_ISSUE_SCALE"]
                and row["listed"] == old_issues[k]["LISTING_DATE"][:10]
            )
            if k in old_quotes:
                for d, o, c, v in old_quotes[k]:
                    overlap += 1
                    if (o, c, v) != quotes[k].get(d):
                        diffs.append([k, d])
    assert set(old_issues) == {
        k for k, x in info.items() if "2026-10" <= x["listed"] <= snap["dates"][-1]
    }
    oldem = m.levels(snap, old_issues, snap["dates"][-1])
    comparison = [
        (k, d, p[0], em[k].get(d, (None,))[0])
        for k in old_issues
        for d, p in oldem[k].items()
        if d >= info[k]["listed"]
    ]
    audit.update(
        old_issues=len(old_issues),
        sina_overlap=overlap,
        sina_diffs=diffs,
        em_overlap=len(comparison),
        em_diffs=[v for v in comparison if v[2] != v[3]],
    )
    recent = [
        (k, d, c, em[k].get(d, (None,))[0])
        for k, pr in quotes.items()
        if info[k]["listed"] >= "2026-10"
        for d, (_, c, _) in pr.items()
    ]
    audit.update(
        close_days=len(recent), close_diffs=[v for v in recent if v[2] != v[3]]
    )
    return ds + AFTER, info, quotes, em, etf, audit


def trade(ds, i, prices, cap, hold):
    # Only the planned date can be in the future. No synthetic market observation.
    day = ds[i]
    t = {"entry": day, "target": ds[i + hold], "cap": cap / 1000 if cap else None}
    if not cap:
        return dict(t, state="screen")
    if day not in prices:
        return dict(t, state="missing")
    op = prices[day][0]
    ref = prices[ds[i - 1]][1]
    if m.mill(op) > cap or m.mill(op) >= m.bound(ref, True):
        return dict(t, state="limit")
    t.update(buy=op, marks={})
    for j in range(i, i + hold + 11):
        if j >= len(ds) or ds[j] > CUT:
            return dict(t, state="open")
        d = ds[j]
        if d in prices:
            sale, close = prices[d][:2]
            if j >= i + hold and m.mill(sale) > m.bound(ref, False):
                return dict(t, state="done", end=d, sell=sale)
            ref = close
        t["marks"][d] = ref
    raise ValueError("unresolved beyond ten days")


def opportunities(ds, info, q, em, audit):
    rows = []
    old = next(t for t in m.read(m.HERE / "trades.json.gz") if t["code"] == BASE)
    audit["n_issues"] = []
    for k, v in sorted(info.items(), key=lambda x: (x[1]["listed"], x[0])):
        d = v["listed"]
        if d < "2026-10":
            continue
        i = ds.index(d)
        ok = m.good(q, em, k, d)
        audit["n_issues"].append({"code": k, "day": d, "ok": ok})
        if not ok:
            continue
        cap = m.through_second(ds, q[k], i)
        t = trade(ds, i + 2, q[k], cap, 10)
        rows.append(dict(t, leg="N", code=k, size=v["size"], listed=d, name=v["name"]))
        if k == BASE:
            assert (
                all(t[j] == old[j] for j in ["entry", "buy", "cap", "end", "sell"])
                and list(t["marks"].values()) == old["marks"]
            )
            audit["base_overlap"] = True
    audit["m_months"] = {}
    for d in ["2026-11-02", "2026-12-01", "2027-01-04"]:
        i = ds.index(d) - 5
        prior = ds[i - 1]
        pool, matched, counts = monthly.select(ds, info, q, em, d, i, 1)
        audit["m_months"][d] = {
            "entry": ds[i],
            "prior": prior,
            "counts": counts,
            "pool": pool,
            "unmatched": [
                k
                for k, x in info.items()
                if x["listed"][:7] == prior[:7] and k not in matched
            ],
        }

        def model(k, i=i, prior=prior):
            ref = q[k][prior][1]
            cap = min(m.mill(ref) * 105 // 100, m.bound(ref, True))
            return trade(ds, i, q[k], cap, 5)

        for k, controls in matched.items():
            t = model(k)
            refs = {c: model(c) for c in controls}
            rows.append(
                dict(
                    t,
                    leg="M",
                    code=k,
                    size=info[k]["size"],
                    listed=info[k]["listed"],
                    name=info[k]["name"],
                    controls=refs,
                )
            )
    return sorted(
        rows, key=lambda t: (t["entry"], -t["size"], t["code"], t["leg"] == "M")
    )


def book(ds, rows, policy, bp, etf):
    fee = bp / 10000
    cash = 1e6
    active = {}
    tickets = []
    daily = []
    peak = 1e6
    dd = 0.0
    for day in ds:
        if not "2026-10" <= day <= CUT:
            continue
        slots = math.floor(cash / 1e5)
        assigned = set()
        for t in rows:
            if t["entry"] != day or t["leg"] not in policy:
                continue
            k = t["code"]
            r = {"entry": day, "code": k, "leg": t["leg"], "name": t["name"], "qty": 0}
            tickets.append(r)
            if k in assigned:
                r["status"] = "same_open"
            elif k in active:
                r["status"] = "handoff" if active[k][0].get("end") == day else "held"
            elif slots == 0:
                r["status"] = "cash"
            else:
                slots -= 1
                assigned.add(k)
                r["status"] = t["state"]
                if "buy" not in t:
                    continue
                qty = 10 * math.floor(10000 / (t["cap"] * (1 + fee)))
                cost = t["buy"] * qty * (1 + fee)
                assert cost <= 1e5 and cash >= cost
                cash -= cost
                r.update(
                    qty=qty, buy=t["buy"], cap=t["cap"], cost=cost, target=t["target"]
                )
                active[k] = (t, r)
        value = 0.0
        for k, (t, r) in list(active.items()):
            if t.get("end") == day:
                proceeds = t["sell"] * r["qty"] * (1 - fee)
                cash += proceeds
                r.update(
                    end=day,
                    sell=t["sell"],
                    profit=proceeds - r["cost"],
                    market=r["cost"] * (etf[day] / etf[r["entry"]] - 1),
                )
                del active[k]
            else:
                mark = r["qty"] * t["marks"][day]
                value += mark
                if day == CUT:
                    r.update(mark=t["marks"][day], floating=mark - r["cost"])
        nav = cash + value
        peak = max(nav, peak)
        dd = min(dd, nav / peak - 1)
        daily.append([day, cash, value, nav])
    closed = [t for t in tickets if "profit" in t]
    realised = sum(t["profit"] for t in closed)
    floating = sum(t.get("floating", 0.0) for t in tickets)
    assert abs(realised + floating - (nav - 1e6)) < 1e-6
    summary = {
        "closed": len(closed),
        "pending": len(active),
        "realised": realised,
        "floating": floating,
        "market": sum(t["market"] for t in closed),
        "dd": dd,
        "nav": nav,
        "skips": dict(Counter(t["status"] for t in tickets if not t["qty"])),
    }
    for key in ("code", "entry"):
        group = Counter()
        for t in closed:
            group[t[key]] += t["profit"]
        if group:
            best, amount = group.most_common(1)[0]
            summary[key] = {
                "best": best,
                "profit": amount,
                "remainder": realised - amount,
            }
    summary["old_n"] = sum(
        t["profit"] for t in closed if t["code"] == BASE and t["leg"] == "N"
    )
    return {"summary": summary, "orders": tickets, "daily": daily}


def gross(t):
    if t["target"] > CUT or t["state"] == "open":
        return None
    return t["sell"] / t["buy"] - 1 if t["state"] == "done" else 0.0


def net(t):
    if gross(t) is None:
        return None
    return (1 + gross(t)) * 0.9985 / 1.0015 - 1 if t["state"] == "done" else 0.0


def events(rows, leg):
    sample = [
        t for t in rows if t["leg"] == leg and not (leg == "N" and t["code"] == BASE)
    ]
    complete = [t for t in sample if net(t) is not None]
    filled = [t for t in complete if "buy" in t]
    batch = defaultdict(list)
    for t in complete:
        batch[t["entry"]].append(t)
    groups = {}
    for d, trades in batch.items():
        r = {"n": len(trades), "net": mean(net(t) for t in trades)}
        if leg == "M":
            refs = [gross(v) for t in trades for v in t["controls"].values()]
            if None not in refs:
                r.update(reference=mean(refs), diff=r["net"] - mean(refs))
        groups[d] = r
    return {
        "n": len(sample),
        "matured": len(complete),
        "filled": len(filled),
        "net": mean(net(t) for t in complete) if complete else None,
        "executed": mean(net(t) for t in filled) if filled else None,
        "weighted": mean(t["net"] for t in groups.values()) if groups else None,
        "batches": groups,
    }


def inspect(t, src, ds, q):
    k = t["code"]
    labels = [
        f"{n // 60:02}:{n % 60:02}"
        for start in (570, 780)
        for n in range(start + 5, start + 121, 5)
    ]
    a = {"code": k, "leg": t["leg"], "entry": t["entry"], "qty": t["qty"]}
    for field in ("entry", "end"):
        if field not in t:
            continue
        d = t[field]
        bars = [r for r in src["prices"][k]["bars"] if r[0][:10] == d]
        vol = sum(r[-1] for r in bars) * (10 if k.startswith("11") else 1)
        check = {"count": len(bars), "ratio": vol / q[k][d][2]}
        a[field + "_check"] = check
        check["ok"] = (
            [r[0][-5:] for r in bars] == labels
            and all(
                0 < lo <= min(o, c) <= max(o, c) <= h and v >= 0
                for _, o, h, lo, c, v in bars
            )
            and abs(bars[0][1] - q[k][d][0]) <= 0.0010001
            and abs(check["ratio"] - 1) <= 0.05
        )
        if not check["ok"]:
            continue
        first = bars[0][-1] * (10 if k.startswith("11") else 1)
        check.update(
            first=first,
            fraction=t["qty"] / first if first else None,
            delayed=bars[1][1],
            extreme=bars[0][2 if field == "entry" else 3],
            prior=q[k][ds[ds.index(d) - 1]][1],
        )
    if "end" not in t or not all(a[f + "_check"]["ok"] for f in ("entry", "end")):
        return a
    buy = a["entry_check"]
    sell = a["end_check"]
    if m.mill(sell["delayed"]) <= m.bound(sell["prior"], False):
        return a
    ok = buy["delayed"] <= t["cap"] and m.mill(buy["delayed"]) < m.bound(
        buy["prior"], True
    )

    def pnl(b, s):
        return t["qty"] * (s * 0.9985 - b * 1.0015)

    stress = pnl(min(buy["extreme"], t["cap"]), sell["extreme"])
    a.update(
        profit=t["profit"],
        late=pnl(buy["delayed"], sell["delayed"]) if ok else 0,
        late_fill=ok,
        entry_effect=t["qty"] * (t["buy"] - buy["delayed"]) * 1.0015 if ok else 0.0,
        exit_effect=t["qty"] * (sell["delayed"] - t["sell"]) * 0.9985 if ok else 0.0,
        missed=0.0 if ok else -t["profit"],
        worst=min(stress, 0) if buy["extreme"] > t["cap"] else stress,
    )
    return a


def main():
    src = read()
    ds, info, q, em, etf, audit = prep(src)
    rows = opportunities(ds, info, q, em, audit)
    accounts = {}
    for policy in ["N", "M", "NM"]:
        for bp in (15, 30, 50):
            result = book(ds, rows, policy, bp, etf)
            if bp == 15:
                fills = [inspect(t, src, ds, q) for t in result["orders"] if t["qty"]]
                checked = [r for r in fills if "late" in r]
                result["checks"] = fills
                result["minutes"] = {
                    j: sum(t[j] for t in checked)
                    for j in (
                        "profit",
                        "late",
                        "worst",
                        "late_fill",
                        "entry_effect",
                        "exit_effect",
                        "missed",
                    )
                }
                minutes = result["minutes"]
                minutes["n"] = len(checked)
                assert (
                    abs(
                        minutes["late"]
                        - sum(
                            minutes[j]
                            for j in ["profit", "entry_effect", "exit_effect", "missed"]
                        )
                    )
                    < 1e-6
                )
                minutes["trim"] = {
                    j: sum(
                        t[j]
                        for t in checked
                        if t["code"] != result["summary"]["code"]["best"]
                    )
                    for j in ("profit", "late", "worst")
                }
            accounts[f"{policy}_{bp}"] = result
    out = {
        "audit": audit,
        "events": {leg: events(rows, leg) for leg in ("N", "M")},
        "opportunities": rows,
        "accounts": accounts,
    }
    (HERE / "results.json").write_text(
        json.dumps(out, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    )
    print(out["events"])
    for k, b in accounts.items():
        print(
            k,
            b["summary"]["closed"],
            b["summary"]["pending"],
            b["summary"]["nav"],
            b.get("minutes"),
        )


if __name__ == "__main__":
    main()
