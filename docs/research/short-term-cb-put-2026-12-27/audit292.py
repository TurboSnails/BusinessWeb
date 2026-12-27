"""Alternative rank, execution, accounting and calendar-score calculations."""

from collections import Counter, defaultdict
from datetime import date
from math import floor
from statistics import mean

import numpy as np

from pdf292 import HERE, load

# isort: split
from events209 import DS, IX, market, read, write


def eq(a, b):
    assert abs(a - b) < 1e-7, (a, b)


def reason(k, i, meta, q, em):
    d = DS[i - 1]
    if k not in meta:
        return "unknown"
    m = meta[k]
    if m["listed"] > DS[i - 21]:
        return "young"
    if not m["size"] or m["size"] < 0:
        return "size"
    if m["notice"] and m["notice"] <= d:
        return "call"
    if d not in q.get(k, {}):
        return "prev"
    if d not in em.get(k, {}) or em[k][d][1] <= 0:
        return "parity"
    if abs(q[k][d][1] / em[k][d][0] - 1) > 0.005:
        return "mismatch"
    if DS[i - 21] not in q[k]:
        return "history"
    return "ok"


def nearest(feat, k):
    a = sorted(set(feat) - {k}, key=lambda u: (abs(feat[k][1] - feat[u][1]), u))[:5]
    keys = sorted(j for j in feat if j[:2] == k[:2])
    matrix = np.array([feat[u] for u in keys])
    rank = []
    for vec in matrix.T:
        ordered = np.sort(vec)
        rank.append(
            np.searchsorted(ordered, vec) + np.searchsorted(ordered, vec, side="right")
        )
    v = np.array(rank).T
    dist = ((v - v[keys.index(k)]) ** 2).sum(axis=1)
    b = [keys[j] for j in np.argsort(dist, kind="stable") if keys[j] != k][:5]
    return a, b


def verify_choice(info, q, em):
    reasons = Counter()
    data = load("selection.csv")
    grouped = defaultdict(list)
    for z in load("windows.csv"):
        for key, day in [("IN", z["start"]), ("OUT", DS[IX[z["end"]] + 1])]:
            grouped[key, day].append(z)
    table = {(z["id"], z["stage"]): z for z in data}
    assert len(table) == len(data) == 852
    for (key, day), rows in grouped.items():
        i = IX[day]
        d = DS[i - 1]
        excluded = {x["code"] for x in rows if x["available"] < day}
        pool = {
            u: [
                q[u][d][1],
                em[u][d][1],
                r["size"],
                q[u][d][1] / q[u][DS[i - 21]][1] - 1,
            ]
            for u, r in info.items()
            if reason(u, i, info, q, em) == "ok"
        }
        for z in rows:
            k = z["code"]
            r = table[z["id"], key]
            assert r["entry"] == day and r["prev"] == d
            why = reason(k, i, info, q, em) if z["available"] < day else "late"
            reasons[key + "_" + why] += 1
            if why != "ok":
                assert r["status"] == ("late" if why == "late" else "unavailable")
                continue
            a, b = nearest(
                {u: t for u, t in pool.items() if u == k or u not in excluded}, k
            )
            assert a == r["A"].split() and b == r["B"].split()
            assert (
                str(
                    round(pool[k][0] * 1000) * 1000
                    <= round(float(z["price"]) * 10000) * 105
                )
                == r["near"]
            )
    return dict(reasons)


def verify_fill(t, q, i, lag):
    pos = i + lag
    day = DS[pos]
    assert t["entry"] == day
    ref = q[DS[i - 1]][1]
    cap = int(round(ref * 1000) * 105 // 100)
    if lag and DS[i] in q:
        ref = q[DS[i]][1]
    high = floor(round(ref * 1000) * 1.2 + 0.5)
    if day >= "2022-08-01":
        cap = min(cap, high)
    eq(t["cap"] * 1000, cap)
    if day not in q:
        assert t["status"] == "missing" and t["net"] == 0
        return
    ask = q[day][0]
    if round(ask * 1000) > cap or (day >= "2022-08-01" and round(ask * 1000) >= high):
        assert t["status"] == "limit" and t["net"] == 0
        return
    bid = 0.0
    for j in range(pos, pos + 16):
        s = DS[j]
        if s not in q:
            continue
        if j >= pos + 5 and (
            s < "2022-08-01"
            or round(q[s][0] * 1000) > floor(round(ref * 1000) * 0.8 + 0.5)
        ):
            bid = q[s][0]
            break
        ref = q[s][1]
    assert t["end"] == s
    eq(t["buy"], ask)
    eq(t["sell"], bid)
    eq(t["gross"], (bid - ask) / ask)
    for key, fee in [("net", 0.0015), ("double", 0.003)]:
        eq(t[key], (bid - ask - (bid + ask) * fee) / (ask * (1 + fee)))


def verify_account(rows, acct):
    days = defaultdict(list)
    for r in rows:
        days[r["entry"]].append(r)
    cash = 1e6
    future = defaultdict(list)
    active = set()
    done = {}
    for d in DS:
        slots = int(cash // 100000)
        for r in sorted(days[d], key=lambda z: (-z["size"], z["code"])):
            k = r["code"]
            if k in active or not slots:
                continue
            slots -= 1
            t = r["primary"][k]
            if "buy" not in t:
                continue
            n = int(1e5 / (10 * 1.0015 * t["cap"])) * 10
            cost = t["buy"] * n * 1.0015
            cash -= cost
            sale = t["sell"] * n * 0.9985
            active.add(k)
            future[t["end"]].append((k, sale))
            gap = date.fromisoformat(t["end"]) - date.fromisoformat(d)
            done[r["id"]] = (n, sale - cost - cost * gap.days / 18250)
        for k, value in future[d]:
            active.remove(k)
            cash += value
    assert len(done) == len(acct["orders"])
    for z in acct["orders"]:
        n, p = done[z["id"]]
        assert n == z["qty"]
        eq(p, z["pnl"] - z["carry"])
    eq(cash - 1e6, acct["summary"]["profit"])
    eq(sum(x[1] for x in done.values()), acct["summary"]["after"])
    return done


def check_stats(rows, summary):
    for key in ("A", "B"):
        actual = np.array(
            [
                r["net"] - mean(r["primary"][u]["gross"] for u in r[key].split())
                for r in rows
            ]
        )
        eq(actual.mean(), summary[key]["mean"])
        score = np.zeros(107)
        for r, v in zip(rows, actual, strict=True):
            eq(r["diff" + key], v)
            d = date.fromisoformat(r["entry"])
            score[(d.year - 2018) * 12 + d.month - 1] += v - actual.mean()
        var = score @ score + sum(
            2 * (1 - i / 4) * (score[:-i] @ score[i:]) for i in (1, 2, 3)
        )
        eq(np.sqrt(var) / len(rows), summary[key]["se"])


def attribution(rows, done):
    return {
        "n": len(rows),
        "net": mean(r["net"] for r in rows),
        "B": mean(r["diffB"] for r in rows),
        "pnl": sum(done.get(r["id"], (0, 0))[1] for r in rows),
    }


def bars(q):
    tape = read(HERE / "bars.json")
    ret = {}
    for key, rec in tape.items():
        series = []
        for d in ("2024-08-19", "2024-08-26"):
            b = rec["days"][d]
            op, _c, v = q[d]
            series.append(
                {
                    "day": d,
                    "first": b[0][1],
                    "open": op,
                    "next": b[1][1],
                    "bars": len(b),
                    "ratio": sum(r[-1] for r in b) * 10 / v,
                    "volume": v,
                    "firstQty": b[0][-1] * 10,
                    "nextQty": b[1][-1] * 10,
                }
            )
        buy, sell = [z["next"] for z in series]
        assert buy <= 105.13 and sell > 164.029
        ret[key] = {"days": series, "net": sell * 0.9985 / (buy * 1.0015) - 1}
    return ret


def main():
    info, q, em, _ = market()
    out = {"coverage": verify_choice(info, q, em), "bars": bars(q["113589"])}
    rows = read(HERE / "orders.json.gz")
    stats = read(HERE / "results.json")
    accounts = read(HERE / "accounts.json.gz")
    count = 0
    for r in rows:
        for w, mode in enumerate(("primary", "late")):
            for k, t in r[mode].items():
                verify_fill(t, q[k], IX[r["entry"]], w)
                count += 1
    out["quotes"] = count
    for k, v in stats.items():
        rs = [
            z
            for z in rows
            if k.startswith(z["stage"]) and (not k.endswith("near") or z["near"])
        ]
        check_stats(rs, v)
        done = verify_account(rs, accounts[k])
        out[k] = {
            "exceptEvent": attribution(
                [r for r in rs if r["id"] != "1220791423"], done
            ),
            "exceptBond": attribution([r for r in rs if r["code"] != "113589"], done),
            "event": done.get("1220791423"),
        }
    write(HERE / "audit.json", out)


if __name__ == "__main__":
    main()
