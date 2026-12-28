"""Second ledger: walk disclosures, use Tencent quotes and Decimal amounts in yuan."""

import bisect
import csv
import gzip
import json
import math
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-twins-2026-12-25"


def archive(name):
    return json.loads(gzip.decompress((SRC / f"{name}.json.gz").read_bytes()))


def replay(code, mode, days, quotes, notices, closures, trades, summary, records):
    cost = D({"free": "0", "double": ".002"}.get(mode, ".001"))
    slip = D(".001") if mode == "tick" else D(0)
    k = 2 if mode == "delay" else 1
    warn = set()
    blocked = set(closures)
    for d, text, _ in notices:
        if "溢价" in text:
            warn.add(bisect.bisect_left(days, d))
        if (
            mode == "strict"
            and "估值" not in text
            and ("停牌" in text or "复牌" in text)
        ):
            blocked.add(d)
    prices = []
    sell = set()
    buy = set()
    for i, d in enumerate(days):
        x = D(quotes[d][1]) if d in quotes else None
        if i and x and prices[-1] and d not in blocked:
            if x > (prices[-1] * D(".9")).quantize(D(".001"), rounding=ROUND_HALF_UP):
                sell.add(i)
            if x < (prices[-1] * D("1.1")).quantize(D(".001"), rounding=ROUND_HALF_UP):
                buy.add(i)
        prices.append(x if x or not prices else prices[-1])
    start = days.index("2022-06-01")
    shares = int(D(100000) // (prices[start] * 100)) * 100
    balance = D(100000) - shares * prices[start]
    initial, tail = shares, balance
    prior = start
    positions = {}
    events = 0
    for i in sorted(warn):
        if i < prior or i + k + 5 >= len(days):
            continue
        j = i + k
        if j not in sell:
            prior = j
            continue
        tr = trades[events]
        events += 1
        assert (days[i], days[j], shares) == (tr["signal"], tr["sell"], tr["before"])
        balance += shares * (prices[j] - slip) * (1 - cost)
        assert balance == D(str(tr["cash"]))
        positions[j] = (0, balance)
        l = next((h for h in range(j + 5, len(days)) if h in buy), None)
        if l is None:
            assert "buy" not in tr
            break
        prior = l
        lot = (prices[l] + slip) * (1 + cost) * 100
        shares = int(balance // lot) * 100
        balance -= lot * (shares // 100)
        assert (days[l], shares, balance) == (
            tr["buy"],
            tr["after"],
            D(str(tr["tail"])),
        )
        positions[l] = (shares, balance)
    assert len(trades) == events
    shares, balance = initial, tail
    for i in range(start, len(days)):
        shares, balance = positions.get(i, (shares, balance))
        wealth = shares * prices[i] + balance
        hold = initial * prices[i] + tail
        if mode == "main":
            rec = records[days[i]]
            assert int(rec["warning"]) == (i in warn)
            assert int(rec["units"]) == shares
            assert [D(rec[x]) for x in ("cash", "wealth", "hold")] == [
                balance,
                wealth,
                hold,
            ]
    assert abs(float(wealth - hold) - summary["edge"]) < 1e-7


def run():
    days = [r[0] for r in archive("prices")["510300"]["rows"]]
    alt = archive("mirror")
    evidence = archive("evidence")
    blocked = json.loads((SRC / "halts.json").read_text())
    results = json.loads((HERE / "results.json").read_text())
    trades = json.loads((HERE / "trades.json").read_text())
    with (HERE / "daily.csv").open() as f:
        daily = list(csv.DictReader(f))
    out = {}
    for code, r in results.items():
        closed = {
            a["day"]
            for a in blocked.values()
            if a["code"] == code and a["tag"] in ("to_close", "until_notice")
        }
        ledger = {d["day"]: d for d in daily if d["code"] == code}
        for mode, v in r["cases"].items():
            replay(
                code,
                mode,
                days,
                alt[code]["rows"],
                evidence[code]["notices"],
                closed,
                trades[code][mode],
                v,
                ledger,
            )
        rounds = trades[code]["main"]
        assert not r["cases"]["main"]["open"]
        # Fractional strategy/hold ratio = product(sale/repurchase) * fee factor ^ n.
        gross = sum(math.log(t["price"] / t["buyPrice"]) for t in rounds)
        friction = len(rounds) * math.log(999 / 1001)
        ratio = math.log1p(r["cases"]["main"]["relative"] / 100)
        out[code] = {
            "daily": len(ledger),
            "replayed": sum(map(len, trades[code].values())),
            "grossLog": 100 * gross,
            "feeLog": 100 * friction,
            "roundingLog": 100 * (ratio - gross - friction),
            "netLog": 100 * ratio,
            "breakEvenBps": 10000 * math.tanh(gross / (2 * len(rounds))),
        }
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    run()
