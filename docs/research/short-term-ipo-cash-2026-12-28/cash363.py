"""Replay cash-reserved applications. All account balances are integer cents."""

import gzip
import json
import math
import sys
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
IPO = HERE.with_name("short-term-ipo-2026-12-28")
sys.path.insert(0, str(IPO))
from audit362 import areas
from draw362 import digits, span
from ipo362 import hac, holm

CAPITAL = (10000, 50000, 100000)
CASES = {
    "open": "首日开盘",
    "low": "首日最低",
    "double": "卖费加倍",
    "reverse": "同日倒序",
}
RUNS = 100000


def read(name, folder=IPO):
    return json.loads(gzip.decompress((folder / (name + ".json.gz")).read_bytes()))


def save(name, data):
    raw = json.dumps(
        data, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).encode()
    (HERE / (name + ".json.gz")).write_bytes(gzip.compress(raw, mtime=0))


def universe():
    return [r for r in read("issues") if r["board"] == "K"]


def histograms(rows):
    notices = read("corrections")
    issues = {r["SECURITY_CODE"]: r for r in read("inputs") + read("extra")}
    books = {}
    for r in rows:
        k = r["code"]
        info = issues[k]
        start, end = span(info)
        terms = notices[k]["terms"] if k in notices else digits(info)
        assert start == 10**11 and max(map(len, terms)) <= 11
        seq = np.concatenate(
            [
                np.arange(int(t), end - start + 1, 10 ** len(t), dtype=np.int64)
                for t in terms
            ]
        )
        assert len(seq) == r["wins"]
        book = [[1]]
        for w in range(1, r["width"] + 1):
            mass = areas(r["total"], w, seq)
            assert (
                min(mass) >= 0
                and sum(mass) == r["total"] - w + 1
                and len(mass) <= w + 1
            )
            book.append(mass)
        assert book[-1] == r["masses"]
        books[k] = book
    return books


def cents(n):
    return int((Decimal(str(n)) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def receipt(r, case):
    value = cents(r["low" if case == "low" else "op"]) * 500
    fee = max(500, (value * (2 if case == "double" else 1) + 200) // 400)
    return value - fee


def order(rows, case):
    return sorted(
        rows,
        key=lambda r: (
            r["sub"],
            -int(r["code"]) if case == "reverse" else int(r["code"]),
        ),
    )


def month_charges(start, stop, fund):
    expense = {}
    d = date.fromisoformat(start)
    while d < date.fromisoformat(stop):
        k = d.isoformat()[:7]
        expense[k] = expense.get(k, 0) + fund * 0.02 / 365
        d += timedelta(days=1)
    return expense


def simulate(rows, books, fund, case="open", runs=RUNS, seed=363):
    """Reserve before allocating. Clear releases strictly before the next application date."""
    seq = order(rows, case)
    cash = np.full(runs, 100 * fund, dtype=np.int64)
    applications = np.zeros(runs, dtype=np.int32)
    lots = np.zeros(runs, dtype=np.int32)
    carry = np.zeros(runs)
    pending = {}
    costs = month_charges(seq[0]["sub"], max(r["listed"] for r in rows), fund)
    drag = sum(costs.values())
    monthly = {m: -v for m, v in costs.items()}
    offers = []
    never_cash = fund * 100
    never_release = {}
    never_n = 0
    never_chance = 1.0
    total_width = 0
    skipped = 0.0
    reduced = 0.0
    expected = 0.0
    expected_lots = 0.0
    peak = 0
    # A separate deterministic stream per issue keeps common quantiles across all scenarios.
    for r in seq:
        k = r["code"]
        today = r["sub"]
        for d in sorted(d for d in pending if d < today):
            cash += pending.pop(d)
            never_cash += never_release.pop(d)
        face = cents(r["face"])
        width = np.minimum(cash // face, r["width"])
        booked = width * face
        cash -= booked
        assert cash.min() >= 0
        never_w = min(never_cash // face, r["width"])
        never_n += int(never_w > 0)
        never_cash -= never_w * face
        peak = max(peak, fund * 100 - never_cash)
        mass = books[k][never_w]
        never_chance *= mass[0] / sum(mass)
        applications += width > 0
        distribution = np.bincount(width, minlength=r["width"] + 1)
        n = runs - int(distribution[0])
        units = int(distribution @ np.arange(len(distribution)))
        total_width += units
        gain = r["profit"] * r["rate"]
        skipped += (1 - n / runs) * r["net"]["open"]
        reduced += (n * r["width"] - units) / runs * gain
        expected += units / runs * gain - n / runs
        chance = [sum(j * v for j, v in enumerate(m)) / sum(m) for m in books[k]]
        expected_lots += float(distribution @ chance / runs)
        u = np.random.default_rng([seed, int(k)]).random(runs)
        won = np.zeros(runs, dtype=np.int32)
        for j in range(1, max(len(m) for m in books[k])):
            cut = np.array([sum(m[:j]) / sum(m) for m in books[k]])
            won += u >= cut[width]
        assert np.all(won <= width)
        lots += won
        amount = receipt(r, case)
        for d, v, empty in [
            (r["pay"], booked - won * face, never_w * face),
            (r["listed"], won.astype(np.int64) * amount, 0),
        ]:
            if d in pending:
                pending[d] += v
            else:
                pending[d] = v
            never_release[d] = never_release.get(d, 0) + empty
        # The debit per lot can exceed a signed 32-bit value after multiplication by days.
        carry += won.astype(float) * (face / 100 * 0.02 * r["days"] / 365)
        effect = (int(won.sum()) * (amount - face) / 100 - n) / runs
        monthly[today[:7]] += effect
        if case == "open":
            offers.append(
                {
                    "code": k,
                    "attempt": n / runs,
                    "full": int(distribution[-1]) / runs,
                    "units": units / runs,
                    "won": int(won.sum()) / runs,
                    "effect": effect,
                    "noHitWidth": never_w,
                }
            )
    for v in pending.values():
        cash += v
    assert never_cash + sum(never_release.values()) == fund * 100
    delta = cash / 100 - fund
    result = delta - applications - drag
    pnl = delta - applications - carry
    assert abs(sum(monthly.values()) - result.mean()) < 1e-7
    assert np.all(applications[lots == 0] == never_n)
    assert (
        abs((lots == 0).mean() - never_chance)
        < 6 * math.sqrt(never_chance * (1 - never_chance) / runs) + 1 / runs
    )
    baseline = sum(r["net"]["open"] for r in seq)
    assert abs(expected + skipped + reduced - baseline) < 1e-6
    t, p = hac(list(monthly.values()))
    return {
        "n": len(rows),
        "attempts": float(applications.mean()),
        "units": total_width / runs,
        "lots": expected_lots,
        "actualLots": float(lots.mean()),
        "zero": never_chance,
        "miss": float((lots == 0).mean()),
        "noHitN": never_n,
        "noHitPeak": peak / 100,
        "gross": float(delta.mean()),
        "drag": drag,
        "mean": float(result.mean()),
        "se": float(result.std(ddof=1) / math.sqrt(runs)),
        "q": np.quantile(result, [0.05, 0.5, 0.95], method="inverted_cdf").tolist(),
        "loss": float((result < 0).mean()),
        "lossFree": float((delta < 0).mean()),
        "same": float(pnl.mean()),
        "baseline": baseline,
        "conditional": expected,
        "skipped": skipped,
        "reduced": reduced,
        "t": t,
        "p": p,
        "monthly": monthly,
        "offers": offers,
    }


def run(rows, books):
    out = {}
    for period, subset in [
        ("all", rows),
        ("since", [r for r in rows if r["sub"] >= "2022"]),
    ]:
        out[period] = {}
        for fund in CAPITAL:
            modes = {}
            for case in CASES:
                modes[case] = simulate(subset, books, fund, case)
                m = modes[case]
                print(
                    period,
                    fund,
                    case,
                    round(m["mean"], 2),
                    round(m["q"][1], 2),
                    round(m["loss"], 5),
                    flush=True,
                )
            out[period][str(fund)] = modes
    adj = holm({k: r["open"]["p"] for k, r in out["all"].items()})
    for k, group in out["all"].items():
        main = group["open"]
        recent = out["since"][k]["open"]
        main["holm"] = adj[k]
        tests = {
            "参与数": main["attempts"] >= 200,
            "月 t": main["t"] >= 3,
            "校正概率": adj[k] <= 0.05,
            "压力均值": min(r["mean"] for r in group.values()) > 0,
        }
        for label, data in [("全期", main), ("后段", recent)]:
            tests[label + "均值"] = data["mean"] > 0
            tests[label + "中位数"] = data["q"][1] > 0
            tests[label + "落后概率"] = data["loss"] < 0.20
        main["failed"] = [k for k, v in tests.items() if not v]
    return out


if __name__ == "__main__":
    rows = universe()
    assert len(rows) == 562
    books = histograms(rows)
    save("blocks", books)
    save("results", run(rows, books))
