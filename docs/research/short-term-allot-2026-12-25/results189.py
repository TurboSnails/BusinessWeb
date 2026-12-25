"""Date-level inference and one-cash-account replays. No reinvestment of sale cash intraday."""

from collections import defaultdict
from statistics import mean, median

from allot189 import (
    HERE,
    RULES,
    TICKET,
    charges,
    json,
    math,
    np,
    pd,
    read,
    save,
    write,
)

# isort: split
from engine import boot


def account(rows, days):
    pending = defaultdict(list)
    for a in rows:
        pending[a["date"]].append(a)
    cash = 1e6
    hold = {}
    trades = []
    missed = []
    nav = []
    for i, d in enumerate(days):
        n = math.floor(cash / TICKET)
        batch = sorted(pending[d], key=lambda r: (-r["adv"], r["bond"]))
        missed.extend(x["bond"] for x in batch[n:])
        for r in batch[:n]:
            if r["status"] != "filled":
                continue
            k = r["bond"]
            assert k not in hold
            cash -= r["paid"] + r["face"]
            hold[k] = (r, i)
            trades.append(r)
        assert cash >= -1e-6
        equity = debt = 0
        for k, (x, at) in list(hold.items()):
            if d == x["sell"]:
                cash += x["received"]
            if d == x["list_day"]:
                cash += x["face"] + x["bond_pnl"]
            if d < x["sell"]:
                marks = [x["stock_in"]] + x["stock_marks"][: i - at + 1]
                equity += next(p for p in reversed(marks) if p is not None)
            if d < x["list_day"]:
                debt += x["face"]
            if d >= max(x["list_day"], x["sell"]):
                del hold[k]
        nav.append([d, cash, equity, debt, cash + equity + debt])
    assert not hold and abs(cash - 1e6 - sum(r["stock_pnl"] + r["bond_pnl"] for r in trades)) < 1e-4
    a = np.array([x[1:] for x in nav])
    v = a[:, 3]
    years = (pd.Timestamp(days[-1]) - pd.Timestamp(days[0])).days / 365.25
    return {
        "buys": len(trades),
        "missed": missed,
        "orders": [x["bond"] for x in trades],
        "nav": cash,
        "cagr": (cash / 1e6) ** (1 / years) - 1,
        "drawdown": float((v / np.maximum.accumulate(v) - 1).min()),
        "stock_weight": float((a[:, 1] / v).mean()),
        "bond_weight": float((a[:, 2] / v).mean()),
        "peak": float(((a[:, 1] + a[:, 2]) / v).max()),
        "daily": nav,
    }


def by_leg(rows):
    q = [a for a in rows if a["status"] == "filled"]
    cols = [
        "stock_intraday",
        "stock_after",
        "stock_pnl",
        "bond_pnl",
        "stock_in",
        "cost",
        "carry",
        "days",
        "face",
        "list_price",
        "cash",
        "raw_net",
    ]
    d = {k: mean(y[k] for y in q) for k in cols}
    d.update(
        n=len(q),
        win=sum(r["cash"] > 0 for r in q) / len(q),
        bond_win=sum(r["bond_pnl"] > 0 for r in q) / len(q),
        median=median(r["cash"] for r in q),
        worst=min(r["cash"] for r in q),
        best=max(r["cash"] for r in q),
        sell_delay=sum(r["sell_delay"] > 0 for r in q),
        below=sum(r["list_price"] < 100 for r in q),
        median_days=median(r["days"] for r in q),
        max_days=max(r["days"] for r in q),
        intraday_cny=mean(r["stock_marks"][0] - r["stock_in"] for r in q),
        overnight_cny=mean(r["stock_out"] - r["stock_marks"][0] for r in q),
        gross=mean(r["cash"] + r["cost"] / TICKET for r in q),
        breakeven=mean(r["cash"] + r["cost"] / TICKET for r in q) * TICKET,
        zero_slippage=mean(
            r["cash"]
            + (
                r["cost"]
                - r["face"] * r["list_price"] / 100 * 0.002
                - charges(r["stock_in"], r["date"], False)
                - charges(r["stock_out"], r["sell"], True)
            )
            / TICKET
            for r in q
        ),
    )
    return d


def screen(rows, days, checked):
    f = pd.DataFrame(rows)
    x = f.groupby("date")[["cash", "market", "raw_net", "next", "stress", "cut"]].mean()
    x.index = pd.DatetimeIndex(x.index)
    tests = {
        k: boot(x[k], pd.Series(1.0, index=x.index), pd.DatetimeIndex(days), 20)
        for k in ["cash", "market"]
    }
    p = max((v.get("p_boot") or 1.0) for v in tests.values())
    net = x.cash
    m = by_leg(rows)
    acct = account(rows, days)
    sample = f[f.bond.isin(checked)].groupby("date").cash.mean()
    stats = {
        "pre": net[net.index.year < 2021].mean(),
        "post": net[net.index.year >= 2021].mean(),
        "trimmed": net.sort_values().iloc[:-10].mean(),
        "next": x.next.mean(),
        "stress": x.stress.mean(),
        "cut": x.cut.mean(),
        "audited": sample.mean() if len(sample) else None,
    }
    watch = (
        len(net) >= 100
        and m["n"] >= 0.85 * len(rows)
        and all(a["mean"] >= 0.0025 and a["t_hac"] >= 3 for a in tests.values())
        and all((v or 0) > 0 for v in stats.values())
        and not f.stuck.any()
        and acct["nav"] > 1e6
    )
    return dict(
        n=len(f),
        dates=len(net),
        matched=len(sample),
        tests=tests,
        p=p,
        **stats,
        net=net.mean(),
        raw_net=x.raw_net.mean(),
        legs=m,
        overnight_by_year={
            str(y): by_leg([r for r in rows if r["date"].startswith(str(y))])
            for y in sorted(set(net.index.year))
        },
        annual={
            str(y): {"count": len(z), "net": z.mean(), "win": float((z > 0).mean())}
            for y, z in net.groupby(net.index.year)
        },
        median=net.median(),
        win=float((net > 0).mean()),
        account=acct,
        screen=bool(watch),
    )


def main():
    data = read("events")
    docs = json.loads((HERE / "documents.json").read_text())
    assert set(docs) == {r["bond"] for r in data["rows"] if r["sample"]} and len(docs) == 94
    checked = {k for k, v in docs.items() if v["verified"]}
    alt = read("sina")
    for r in data["rows"]:
        change = 0.0
        if r["bond"] in alt and r["status"] == "filled":
            other = alt[r["bond"]]["prices"].get(r["list_day"])
            if other:
                change = (other[0] - r["list_price"]) * r["face"] * 0.998 / 100
        r["alt_delta"] = change
    tests = {}
    paths = {}
    for key in RULES:
        rows = [x for x in data["rows"] if key in x["rules"]]
        r = screen(rows, data["days"], checked)
        r["secondary_change_cny"] = sum(a["alt_delta"] for a in rows)
        paths[key] = r["account"].pop("daily")
        tests[key] = r
        print(
            key,
            r["n"],
            r["dates"],
            r["net"],
            r["matched"],
            r["account"]["nav"],
            r["account"]["drawdown"],
            flush=True,
        )
    h = 0.0
    for i, k in enumerate(sorted(tests, key=lambda k: tests[k]["p"])):
        r = tests[k]
        h = max(h, min(1.0, r["p"] * (len(RULES) - i)))
        r.update(holm=h, watch=bool(r["screen"] and h <= 0.05))
    save("results", tests)
    write("accounts", paths)


if __name__ == "__main__":
    main()
