"""Incremental cash from selling and then restoring an existing convertible lot."""

import gzip
import re
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from statistics import mean

from fetch353 import HERE

# isort: split
import events209 as src
import pandas as pd
import stats209 as stats
from events209 import DS, IX, m, read, write

RULES = ["W", "H", "L"]
FEE = 0.0015
stats.DATES = [d for d in DS if "2022-08-01" <= d <= "2026-11-02"]


def csv(rows, name):
    z = pd.DataFrame(rows)
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(z.to_csv(index=False).encode(), mtime=0)
    )
    return z


def valid(title):
    return bool(
        "公告" in title
        and re.search("预计|可能", title)
        and re.search("(预计|可能).*(满足|达到|触发).*赎回条件", title)
        and not re.search(
            "更正|补充|修订|取消|到期|重新计算|不行使|不(提前)?赎回", title
        )
    )


def titles(info):
    parts = read(HERE / "index.json.gz")
    assert all(b["key"] == "赎回条件" and b["n"] == len(b["rows"]) for b in parts)
    rows = [dict(r) for b in parts for r in b["rows"]]
    assert len(rows) == len({r["id"] for r in rows}) == 926
    company = defaultdict(list)
    for k, v in info.items():
        company[v["stock"]].append(k)
    rows.sort(
        key=lambda r: (
            max(r["stamp"][:10], r["path"].split("/")[1]),
            r["stamp"],
            r["id"],
        )
    )
    for r in rows:
        day = max(r["stamp"][:10], r["path"].split("/")[1])
        r.update(day=day, entry=DS[bisect_right(DS, day)], reason="title")
        if not valid(r["title"]):
            continue
        codes = [
            k
            for k in company[r["stock"]]
            if info[k]["listed"] <= day and info[k]["name"] in r["title"]
        ]
        if len(codes) != 1:
            r["reason"] = "name"
            continue
        k = codes[0]
        r.update(code=k, name=info[k]["name"], reason="matched")
    return sorted(rows, key=lambda r: (r["entry"], r["stamp"], r["id"]))


def match(rows, info, q, em):
    exclude = defaultdict(set)
    last = {}
    for r in rows:
        if "code" not in r:
            continue
        k, d = r["code"], r["entry"]
        exclude[d].add(k)
        if IX[d] - last.get(k, -100) <= 20:
            r["reason"] = "repeat"
            continue
        last[k] = IX[d]
    features = {}
    for r in rows:
        if r["reason"] != "matched":
            continue
        k, t = r["code"], r["entry"]
        i = IX[t]
        d = DS[i - 1]
        if not src.eligible(k, i, info, q, em):
            r["reason"] = "pool"
            continue
        if t not in features:
            features[t] = {
                u: [
                    q[u][d][1],
                    em[u][d][1],
                    v["size"],
                    q[u][d][1] / q[u][DS[i - 21]][1] - 1,
                ]
                for u, v in info.items()
                if src.eligible(u, i, info, q, em)
            }
        peers = src.rank_pairs(
            k, {u: v for u, v in features[t].items() if u == k or u not in exclude[t]}
        )
        if not peers:
            r["reason"] = "peers"
            continue
        p, v = em[k][d]
        bp = round((p / v - 1) * 10000)
        r.update(
            prev=d,
            premium=bp / 10000,
            W=True,
            H=bp >= 500,
            L=bp < 500,
            A=" ".join(peers[0]),
            B=" ".join(peers[1]),
            venue="sh" if k.startswith("11") else "sz",
        )
    return [r for r in rows if r["reason"] == "matched"]


def coupons():
    out = defaultdict(dict)
    for r in read(m.SNAP)["cb_list"]:
        if not r["VALUE_DATE"]:
            continue
        rates = re.findall(r"(\d+(?:\.\d+)?)\s*[%％]", r["INTEREST_RATE_EXPLAIN"] or "")
        for year, v in enumerate(rates[:-1], 1):
            d = str((pd.Timestamp(r["VALUE_DATE"]) + pd.DateOffset(years=year)).date())
            if DS[0] <= d <= DS[-1]:
                out[r["SECURITY_CODE"]][DS[bisect_left(DS, d)]] = float(v)
    return out


def leg(q, c, i, delay=0):
    base = q[DS[i - 1]][1]
    start = i + delay
    ref = q.get(DS[i], (0, base))[1] if delay else base
    d = DS[start]
    r = {
        "base": base,
        "sold": False,
        "stuck": False,
        "sellDay": d,
        "gross": 0.0,
        "net": 0.0,
        "double": 0.0,
        "pnl": 0.0,
        "marked": 0.0,
        "coupon": 0.0,
        "fee": 0.0,
        "lateDays": 0,
    }
    if d not in q or m.mill(q[d][0]) <= m.bound(ref, False):
        return r
    sell = q[d][0]
    for j in range(start, start + 16):
        day = DS[j]
        if day not in q:
            continue
        op, close, _ = q[day]
        if j >= start + 5 and m.mill(op) < m.bound(ref, True):
            buy = op
            break
        ref = close
    else:
        buy = 2 * sell
        r["stuck"] = True
    interest = sum(v for dt, v in c.items() if d < dt <= day)
    fee = (sell + buy) * FEE
    gross = sell - buy - interest
    mark = ref if r["stuck"] else buy
    r.update(
        sold=True,
        sell=sell,
        buy=buy,
        buyDay=day,
        gross=gross / base,
        net=(gross - fee) / base,
        double=(gross - 2 * fee) / base,
        pnl=100 * (gross - fee),
        marked=(sell - mark - interest - (sell + mark) * FEE) / base,
        coupon=interest / base,
        fee=fee / base,
        lateDays=j - start - 5,
    )
    return r


def price(events, q, em, c):
    trades = []
    targets = []
    for r in events:
        k, i = r["code"], IX[r["entry"]]
        legs = {}
        for u in sorted({k, *r["A"].split(), *r["B"].split()}):
            x = leg(q[u], c[u], i)
            late = leg(q[u], c[u], i, 1)
            legs[u] = dict(
                **x, late=late["net"], lateGross=late["gross"], lateStuck=late["stuck"]
            )
            for lag, a in enumerate([x, late]):
                trades.append(dict(id=r["id"], code=u, delay=lag, target=u == k, **a))
        y = r | legs[k]
        for g in "AB":
            ctr = [legs[u] for u in r[g].split()]
            assert len(ctr) == 5
            for v in ["gross", "net", "lateGross", "stuck", "lateStuck"]:
                y[g + v] = mean(b[v] for b in ctr)
        d0, d1 = DS[i - 1], DS[i + 4]
        if (
            y["sold"]
            and not y["stuck"]
            and d1 in em[k]
            and d1 in q[k]
            and m.good(q, em, k, d1)
        ):
            p = y["base"]
            raw = (p - q[k][d1][1]) / p
            y["parity"] = (em[k][d0][1] - em[k][d1][1]) / p
            y["premiumPart"] = raw - y["parity"]
            y["openDiff"] = (y["sell"] - y["buy"]) / p - raw
            y["cost"] = -y["coupon"] - y["fee"]
            assert (
                abs(
                    sum(y[v] for v in ["parity", "premiumPart", "openDiff", "cost"])
                    - y["net"]
                )
                < 1e-12
            )
        targets.append(y)
    csv(trades, "legs")
    return csv(targets, "events")


def assess(z, g):
    def calc(a):
        return (a.net - (a[g + "gross"] if g else 0)).groupby(a.entry).mean()

    d = calc(z)
    lag = z.late - (z[g + "lateGross"] if g else 0)
    double = z.double - (z[g + "gross"] if g else 0)
    tests = {
        "before": d[d.index < "2025"].mean(),
        "after": d[d.index >= "2025"].mean(),
        "sh": calc(z[z.venue == "sh"]).mean(),
        "sz": calc(z[z.venue == "sz"]).mean(),
        "drop10": d.sort_values().iloc[:-10].mean(),
        "late": lag.groupby(z.entry).mean().mean(),
        "double": double.groupby(z.entry).mean().mean(),
    }
    return {
        "diff": d.mean(),
        "sameFee": (z.net - (z[g + "net"] if g else 0)).groupby(z.entry).mean().mean(),
        **stats.infer(d),
        "checks": tests,
    }


def report(z):
    d = z.groupby("entry").mean(numeric_only=True)
    parts = ["parity", "premiumPart", "openDiff", "cost", "net"]
    a = z.dropna(subset=parts)
    return {
        "n": len(z),
        "days": len(d),
        "codes": z.code.nunique(),
        "fill": float(z.sold.mean()),
        "unresolved": int(z.stuck.sum()),
        "delayed": int(z.lateDays.gt(0).sum()),
        "lateStuck": int(z.lateStuck.sum()),
        "net": d.net.mean(),
        "gross": d.gross.mean(),
        "marked": d.marked.mean(),
        "win": float((d.net > 0).mean()),
        "profit": float(z.pnl.sum()),
        "maxCash": float(max(0, -z.pnl.min())),
        "coupon": int(z.coupon.gt(0).sum()),
        "splitN": len(a),
        "split": a.groupby("entry")[parts].mean().mean().to_dict(),
        **{g or "hold": assess(z, g) for g in ["", "A", "B"]},
    }


def main():
    info, q, em, _ = src.market()
    rows = titles(info)
    ev = match(rows, info, q, em)
    csv(rows, "selection")
    print(Counter(x["reason"] for x in rows), flush=True)
    z = price(ev, q, em, coupons())
    out = {k: report(z[z[k]]) for k in RULES}
    for r in out.values():
        r["p"] = max(r[g]["p"] for g in ["hold", "A", "B"])
    adj = 0
    for i, r in enumerate(sorted(out.values(), key=lambda r: r["p"])):
        adj = max(adj, min(1, (len(out) - i) * r["p"]))
        r["holm"] = adj
        r["watch"] = bool(
            r["days"] >= 80
            and r["n"] >= 100
            and r["fill"] >= 0.85
            and not r["unresolved"]
            and not r["lateStuck"]
            and r["profit"] > 0
            and adj <= 0.05
            and all(
                r[g]["diff"] >= 0.0025
                and r[g]["t"] >= 3
                and all(v > 0 for v in r[g]["checks"].values())
                for g in ["hold", "A", "B"]
            )
        )
    write(HERE / "results.json", out)
    for k, r in out.items():
        print(k, r["n"], r["days"], r["net"], r["profit"], r["holm"], r["watch"])


if __name__ == "__main__":
    main()
