"""Calendar inference and funded portfolios for L-195."""

import gzip
import json
from collections import Counter, defaultdict
from statistics import mean, median

import numpy as np
import pandas as pd
from newcb195 import END, FEE, HERE, NEW, RULES, START, TICKET, save


def select(rows, rule):
    field = "ten" if rule == "R10" else "five"
    return [(r, r[field]) for r in rows if rule in r.get("rules", [])]


def account(pairs, calendar, start=START):
    pending = defaultdict(list)
    for r, f in pairs:
        x = f["main"][r["code"]]
        pending[x["buy_day"]].append((r, x))
    days = [s for s in calendar if s >= start]
    ix = {d: i for i, d in enumerate(days)}
    cash = 1e6
    hold = {}
    missed = []
    orders = []
    nav = []
    carry = 0.0
    total = 0.0
    for i, d in enumerate(days):
        group = sorted(pending[d], key=lambda a: (-a[0]["size"], a[0]["code"]))
        slots = int(cash // TICKET)
        missed.extend(x["code"] for _, x in group[slots:])
        for _, x in group[:slots]:
            if not x["qty"]:
                continue
            k = x["code"]
            assert k not in hold
            paid = x["qty"] * x["quote"] * (1 + FEE)
            assert paid <= TICKET + 1e-8
            total += paid
            cash -= paid
            carry += (
                paid * 0.02 * (pd.Timestamp(x["sell_day"]) - pd.Timestamp(d)).days / 365
            )
            orders.append(k)
            hold[k] = x
        assert cash >= -1e-6
        value = 0.0
        for k, x in list(hold.items()):
            if x["sell_day"] == d:
                cash += x["qty"] * x["sell"] * (1 - FEE)
                del hold[k]
            else:
                value += x["qty"] * x["marks"][i - ix[x["buy_day"]]]
        nav.append([d, cash, value, cash + value])
    assert not hold
    years = (pd.Timestamp(days[-1]) - pd.Timestamp(days[0])).days / 365.25
    v = np.array([r[-1] for r in nav])
    return {
        "orders": orders,
        "missed": missed,
        "daily": nav,
        "buys": len(orders),
        "paid": total,
        "nav": cash,
        "carry": carry,
        "profit_after_carry": cash - 1e6 - carry,
        "cagr": (cash / 1e6) ** (1 / years) - 1,
        "mdd": float((v / np.maximum.accumulate(v) - 1).min()),
        "weight": float(np.mean([r[2] / r[3] for r in nav])),
    }


def test_mean(x, dates):
    m = x.mean()
    s = x.reindex(dates)
    mask = s.notna().to_numpy(dtype=float)
    v = (s - m).fillna(0).to_numpy()
    n = len(v)
    ss = v @ v + 2 * sum((1 - lag / 21) * (v[:-lag] @ v[lag:]) for lag in range(1, 21))
    t = m * mask.sum() / np.sqrt(ss) if ss > 1e-24 else None
    # Prefix sums over circular blocks. Last block truncated to n trading days.
    rng = np.random.default_rng(195)
    idx = rng.integers(0, n, size=(9999, (n + 20) // 21))
    end = idx + 21
    end[:, -1] = idx[:, -1] + (n - 1) % 21 + 1

    def sums(z):
        cum = np.cumsum(np.r_[0.0, z, z[:20]])
        return (cum[end] - cum[idx]).sum(axis=1)

    num, den = sums(v), sums(mask)
    ok = den > 0
    p = (
        (1 + int((num[ok] >= m * den[ok]).sum())) / (1 + int(ok.sum()))
        if t is not None and len(x) >= 10
        else 1.0
    )
    return {"mean": m, "t": t, "p": p, "valid_blocks": int(ok.sum())}


def holm(ps):
    out = {}
    mx = 0.0
    for i, k in enumerate(sorted(ps, key=ps.get)):
        mx = max(mx, min(1.0, (len(ps) - i) * ps[k]))
        out[k] = mx
    return out


def flatten(r, f):
    q = f["main"]
    later = f["later"]
    k = r["code"]
    x = q[k]
    row = {
        "date": r["date"],
        "code": k,
        "status": x["status"],
        "filled": int(x["qty"] > 0),
        "gross": x["gross"],
        "net": x["net"],
        "stress": x["stress"],
        "late": later[k]["net"],
        "gap": x["quote"] / r["close"] - 1 if x["quote"] else None,
    }
    for h in ("a", "b"):

        def avg(book, metric, h=h):
            return mean(book[j][metric] for j in r[h])

        ctrl = avg(q, "gross")
        row.update(
            {
                h: x["net"] - ctrl,
                h + "_gross": ctrl,
                h + "_both": x["net"] - avg(q, "net"),
                h + "_stress": x["stress"] - ctrl,
                h + "_late": later[k]["net"] - avg(later, "gross"),
                h + "_filled": mean(int(q[j]["qty"] > 0) for j in r[h]),
                h + "_v_dist": mean(abs(r["levels"][j][1] - r["value"]) for j in r[h]),
                h + "_p_dist": mean(abs(r["levels"][j][0] - r["close"]) for j in r[h]),
            }
        )
    return row


def report(pairs, calendar, rule, start=START, end=END):
    acc = account(pairs, calendar, start)
    z = {
        "n": len(pairs),
        "dates": 0,
        "watch": False,
        "p": 1.0,
        "account": {
            k: v for k, v in acc.items() if k not in ("daily", "orders", "missed")
        },
    }
    if not pairs:
        return z, acc, []
    rows = [flatten(*p) for p in pairs]
    df = pd.DataFrame(rows)
    tab = df.groupby("date").mean(numeric_only=True)
    z.update(
        dates=len(tab),
        status=dict(Counter(df.status)),
        fill=df.filled.mean(),
        avg=tab.mean().to_dict(),
        win=(df.loc[df.filled == 1, "net"] > 0).mean() if df.filled.any() else None,
        worst=df.net.min(),
        median=median(df.net),
        pooled=df.net.mean(),
    )
    if not np.isfinite(z["avg"]["gap"]):
        z["avg"]["gap"] = None
    z["parts"] = {}
    for k, v in {
        "pre": df.date < NEW,
        "post": df.date >= NEW,
        "sh": df.code.str.startswith("11"),
        "sz": df.code.str.startswith("12"),
    }.items():
        a = df[v].groupby("date")[["a", "b", "net"]].mean()
        z["parts"][k] = a.mean().to_dict() | {"dates": len(a)} if len(a) else None
    z["annual"] = {
        str(y): g[["a", "b", "net"]].mean().to_dict() | {"dates": len(g)}
        for y, g in tab.groupby(tab.index.str[:4])
    }
    dates = [d for d in calendar if start <= d <= end]
    for h in ["a", "b"]:
        z[h] = test_mean(tab[h], dates)
        z[h]["trim"] = tab[h].sort_values().iloc[:-10].mean() if len(tab) > 10 else None
    z["p"] = max(z[h]["p"] for h in ("a", "b"))
    z["zero"] = sum(
        x["status"] == "zero" for r, f in pairs for g in f.values() for x in g.values()
    )
    return z, acc, rows


def watch(k, r):
    parts = ["sh", "sz", "post"] + ([] if k == "H5" else ["pre"])
    return bool(
        r["dates"] >= 100
        and r["fill"] >= 0.85
        and r["holm"] <= 0.05
        and r["avg"]["net"] > 0
        and r["account"]["profit_after_carry"] > 0
        and r["zero"] == 0
        and all(
            r[h]["mean"] >= 0.0025
            and (r[h]["t"] or 0) >= 3
            and r[h]["trim"] > 0
            and r["avg"][h + "_late"] > 0
            and r["avg"][h + "_stress"] > 0
            and all(r["parts"][part] and r["parts"][part][h] > 0 for part in parts)
            for h in ("a", "b")
        )
    )


def main():
    z = json.loads(gzip.decompress((HERE / "events.json.gz").read_bytes()))
    calendar = json.loads((HERE / "calendar.json").read_text())
    results, accounts, summary = {}, {}, {}
    for rule in RULES:
        results[rule], accounts[rule], summary[rule] = report(
            select(z, rule), calendar, rule
        )
    adj = holm({k: v["p"] for k, v in results.items()})
    for k, r in results.items():
        r["holm"] = adj[k]
        r["watch"] = watch(k, r)
        print(k, r["n"], r["dates"], r.get("avg", {}).get("net"), adj[k], r["watch"])
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False) + "\n"
    )
    save(HERE / "accounts.json.gz", accounts)
    save(HERE / "summary.json.gz", summary)


if __name__ == "__main__":
    main()
