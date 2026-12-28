"""Independent execution ledger using Tencent prices, raw publication dates and Decimal."""

import bisect
import csv
import gzip
import json
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from math import log, prod
from pathlib import Path

HERE = Path(__file__).resolve().parent
A = HERE.parent / "short-term-twins-2026-12-25"
B = HERE.parent / "short-term-qdii-transfer-2026-12-28"
ORIG = HERE.parent / "short-term-qdii-inventory-2026-12-28"


def load(base, name):
    return json.loads(gzip.decompress((base / f"{name}.json.gz").read_bytes()))


def scenario(days, code, quotes, notices, halts, mode, journal, book, summary):
    k = 2 if mode == "delay" else 1
    slippage = D(".001") if mode == "tick" else D(0)
    rate = D({"free": "0", "double": ".002"}.get(mode, ".001"))
    closed = {
        a["day"]
        for a in halts.values()
        if a["code"] == code and a["tag"] in ("until_notice", "to_close")
    }
    warn = set()
    for d, title, _ in notices:
        if "溢价" in title:
            warn.add(bisect.bisect_left(days, d))
        if (
            mode == "strict"
            and ("复牌" in title or "停牌" in title)
            and "估值" not in title
        ):
            closed.add(d)
    factor = [4 if code == "159941" and d >= "2022-07-05" else 1 for d in days]
    prices = []
    can_sell = set()
    can_buy = set()
    for i, d in enumerate(days):
        q = D(quotes[d][1]) if d in quotes else None
        prior = prices[-1] * factor[i - 1] / factor[i] if i else None
        if i and q and d not in closed:
            if q > (prior * D(".9")).quantize(D(".001"), rounding=ROUND_HALF_UP):
                can_sell.add(i)
            if q < (prior * D("1.1")).quantize(D(".001"), rounding=ROUND_HALF_UP):
                can_buy.add(i)
        prices.append(q or prior)
    first = int(D(100000) // (prices[1] * 100)) * 100
    tail = D(100000) - first * prices[1]
    balance = tail
    positions = {}
    next_signal = 1
    count = 0
    bought = None
    for t in sorted(warn):
        if t < next_signal or t + k + 5 >= len(days):
            continue
        a = t + k
        if a not in can_sell:
            next_signal = a
            continue
        shares = first * factor[a] if bought is None else bought
        sale = prices[a] - slippage
        balance += shares * sale * (1 - rate)
        entry = journal[count]
        count += 1
        assert (days[t], days[a], shares, balance, sale * 1000) == (
            entry["signal"],
            entry["sell"],
            entry["before"],
            D(str(entry["cash"])),
            entry["price"],
        )
        positions[a] = (0, balance)
        b = next((i for i in range(a + 5, len(days)) if i in can_buy), None)
        if b is None:
            assert "buy" not in entry
            break
        unit = (prices[b] + slippage) * (1 + rate)
        bought = int(balance // (unit * 100)) * 100
        balance -= bought * unit
        assert (days[b], bought, balance, b - a - 5) == (
            entry["buy"],
            entry["after"],
            D(str(entry["tail"])),
            entry["late"],
        )
        positions[b] = (bought, balance)
        next_signal = b
    assert count == len(journal)
    balance = tail
    shares = first
    weights = []
    returns = []
    for i in range(1, len(days)):
        shares, balance = positions.get(
            i, (shares * factor[i] // factor[i - 1], balance)
        )
        wealth = balance + prices[i] * shares
        hold = tail + first * factor[i] * prices[i]
        if mode == "main":
            d = book[days[i]]
            assert [D(d[x]) for x in ("cash", "wealth", "hold", "units")] == [
                balance,
                wealth,
                hold,
                shares,
            ]
            assert int(d["warning"]) == (i in warn)
            assert int(d["sell"]) == (i in can_sell) and int(d["buy"]) == (i in can_buy)
            if i + 1 < len(days):
                weights.append((days[i + 1][:4], (wealth - balance) / wealth))
                returns.append(
                    prices[i + 1] * factor[i + 1] / (prices[i] * factor[i]) - 1
                )
    assert abs(float(wealth - hold) - summary["edge"]) < 1e-7
    if mode == "main":
        annual = {}
        for y in {y for y, _ in weights}:
            part = [w for label, w in weights if label == y]
            annual[y] = sum(part) / len(part)
        mark = D(100000)
        for i, ((y, _), r) in enumerate(zip(weights, returns, strict=True), 2):
            mark *= 1 + annual[y] * r
            assert abs(mark - D(book[days[i]]["fixed"])) < D("0.000001")
    return count


def compare_dates(main, delay, cases):
    # Diagnostic only. Identify shared disclosures, including changed account tails.
    a = {t["signal"]: t["logGain"] for t in main}
    b = {t["signal"]: t["logGain"] for t in delay}
    common = sorted(a.keys() & b.keys())
    same = sum(b[k] - a[k] for k in common)
    left = {t["signal"]: t for t in main}
    right = {t["signal"]: t for t in delay}
    sale = sum(log(right[k]["price"] / left[k]["price"]) for k in common)
    rebuy = sum(log(left[k]["buyPrice"] / right[k]["buyPrice"]) for k in common)
    removed = -sum(v for k, v in a.items() if k not in b)
    added = sum(v for k, v in b.items() if k not in a)
    idle = cases["delay"]["idleLog"] - cases["main"]["idleLog"]
    net = log(cases["delay"]["wealth"] / cases["main"]["wealth"])
    assert abs(net - (same + removed + added + idle)) < 1e-9
    return {
        "common": common,
        "removed": len(a) - len(common),
        "added": len(b) - len(common),
        "sameLog": 100 * same,
        "saleLog": 100 * sale,
        "repurchaseLog": 100 * rebuy,
        "lotLog": 100 * (same - sale - rebuy),
        "selectionLog": 100 * (removed + added),
        "idleLog": 100 * idle,
        "netLog": 100 * net,
    }


def run():
    days = [d[0] for d in load(A, "prices")["510300"]["rows"] if d[0] >= "2022-05-31"]
    prices = load(A, "mirror") | load(B, "mirror")
    evidence = load(A, "evidence") | load(B, "evidence")
    halts = json.loads((B / "halts.json").read_text())
    results = json.loads((HERE / "results.json").read_text())
    trades = json.loads((HERE / "trades.json").read_text())
    attr = json.loads((HERE / "attribution.json").read_text())
    with (HERE / "daily.csv").open() as f:
        raw = list(csv.DictReader(f))
    out = {}
    for c, r in results.items():
        rows = {v["day"]: v for v in raw if v["code"] == c}
        assert list(rows) == days[1:]
        counts = {}
        for mode, case in r["cases"].items():
            counts[mode] = scenario(
                days,
                c,
                prices[c]["rows"],
                evidence[c]["notices"],
                halts,
                mode,
                trades[c][mode],
                rows,
                case,
            )
        out[c] = {
            "daily": len(rows),
            "orders": counts,
            "delay": compare_dates(trades[c]["main"], trades[c]["delay"], r["cases"]),
        }
    for c, v in (json.loads((ORIG / "trades.json").read_text()) | trades).items():
        nav = evidence[c]["nav"]
        px = prices[c]["rows"]
        matched = [
            (t["sell"], t["buy"])
            for t in v["main"]
            if "buy" in t and t["sell"] in nav and t["buy"] in nav
        ]
        assert len(matched) == attr[c]["matched"]
        changes = prod(nav[a] / nav[b] for a, b in matched)
        gap = prod(
            (float(px[a][1]) / nav[a]) / (float(px[b][1]) / nav[b]) for a, b in matched
        )
        assert abs(log(changes) * 100 - attr[c]["nav"]) < 1e-8
        assert abs(log(gap) * 100 - attr[c]["other"]) < 1e-8
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    for c, r in out.items():
        d = r["delay"]
        print(
            c,
            sum(r["orders"].values()),
            len(d["common"]),
            d["removed"],
            d["added"],
            *(round(d[k], 3) for k in ["sameLog", "selectionLog", "idleLog", "netLog"]),
        )


if __name__ == "__main__":
    run()
