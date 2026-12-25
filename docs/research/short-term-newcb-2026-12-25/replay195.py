"""Reapply all six fixed rules to disjoint listing dates. Only bond data."""

import gzip
import json
from collections import Counter

import pandas as pd
from audit195 import account_check, check_trade, daily_agg
from newcb195 import HERE, RULES, SNAP, Market, save
from stats195 import holm, report, select

FIRST = "2023-09-16"
LAST = "2026-10-15"
FINAL = "2026-11-27"
QUOTES = HERE / "later_quotes.json.gz"


def calendar():
    snap = json.loads(gzip.decompress(SNAP.read_bytes()))
    quotes = json.loads(gzip.decompress(QUOTES.read_bytes()))
    index = {r[0] for key in ["cs_000832", "em_000832"] for r in snap[key]}
    days = sorted(
        d for d in index.intersection(snap["dates"]) if "2023-05-01" <= d <= FINAL
    )
    active = Counter(
        d
        for prices in quotes.values()
        for d, o, c, v in prices
        if d >= days[0] and min(o, c, v) > 0
    )
    assert set(days) == set(active), (set(days) - set(active), set(active) - set(days))
    assert days[-1] == FINAL
    return days


def breakdown(m, events):
    detail = []
    for r in events:
        if r["status"] != "ok":
            continue
        d, k = r["date"], r["code"]
        x = r["ten"]["main"][k]
        over = x["status"] == "over"
        hyp = m.trade(k, d, True, unlimited=True) if over else None
        detail.append(
            {
                "code": k,
                "date": d,
                "year": d[:4],
                "status": x["status"],
                "buy": int(x["qty"] > 0),
                "gap": x["quote"] / r["close"] - 1 if x["quote"] else None,
                "net": x["net"],
                "over_net": hyp["net"] if over else None,
                "capped": "H5" in r["rules"],
            }
        )
    tab = pd.DataFrame(detail)
    tab.to_csv(HERE / "later_access.csv", index=False)

    def describe(z):
        f = z[z.buy == 1]
        return {
            "n": len(z),
            "filled": len(f),
            "status": dict(Counter(z.status)),
            "gap": z.gap.mean(),
            "filled_gap": f.gap.mean() if len(f) else None,
            "filled_net": f.net.mean() if len(f) else None,
            "over_net": z.over_net.mean() if z.over_net.count() else None,
            "pooled": z.net.mean(),
            "by_day": z.groupby("date").net.mean().mean(),
        }

    return {
        "all": describe(tab),
        "capped": describe(tab[tab.capped]) if tab.capped.any() else None,
        "annual": {y: describe(g) for y, g in tab.groupby("year")},
    }


def run():
    ds = calendar()
    m = Market(
        start=FIRST, end=LAST, cut=FINAL, quotes=QUOTES, days=ds, n=174, prefix="later_"
    )
    events = m.run()
    prices = {
        k: {d: v for d, v in data.items() if min(v) > 0} for k, data in m.q.items()
    }
    count = 0
    for r in events:
        if r["status"] != "ok":
            continue
        for field in ("five", "ten"):
            for step in ("main", "later"):
                for k, x in r[field][step].items():
                    check_trade(
                        x,
                        ds,
                        m.ix[r["date"]],
                        field == "ten",
                        int(step == "later"),
                        prices[k],
                    )
                    count += 1
    results, accounts, summary = {}, {}, {}
    for rule in RULES:
        pairs = select(events, rule)
        z, acc, rows = report(pairs, ds, rule, FIRST, LAST)
        z.pop("watch")
        if pairs:
            for h in ("net", "a", "b"):
                avg = daily_agg([(r["date"], r[h]) for r in rows])
                assert abs(avg - z["avg"][h]) < 1e-12
        account_check(
            acc,
            [d for d in ds if d >= FIRST],
            {r["code"]: f["main"][r["code"]] for r, f in pairs},
        )
        results[rule], accounts[rule], summary[rule] = z, acc, rows
    adj = holm({k: v["p"] for k, v in results.items()})
    for k, r in results.items():
        r["holm"] = adj[k]
        print(k, r["n"], r["dates"], r.get("avg", {}).get("net"), adj[k])
    aux = breakdown(m, events)
    aux["checked_legs"] = count
    aux["excluded"] = [r for r in events if r["status"] != "ok"]
    print(aux)
    for key, obj in [("access", aux), ("results", results)]:
        (HERE / ("later_" + key + ".json")).write_text(
            json.dumps(obj, indent=2, allow_nan=False) + "\n"
        )
    save(HERE / "later_accounts.json.gz", accounts)
    save(HERE / "later_summary.json.gz", summary)


if __name__ == "__main__":
    run()
