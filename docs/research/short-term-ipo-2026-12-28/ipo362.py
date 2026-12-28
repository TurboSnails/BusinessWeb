"""Conditional account outcomes, using full contiguous allocation blocks."""

import math
from datetime import date

import numpy as np
import pandas as pd
from draw362 import HERE, digits, read, span, valid, write

BOARDS = {"K": "科创板", "C": "创业板"}
LABELS = {
    b + s: name + " · " + policy
    for b, name in BOARDS.items()
    for s, policy in [("A", "全部申购"), ("B", "每签不超过一万元")]
}
MODES = ["open", "close", "low", "local", "double", "free"]
RUNS = 100000


def counts(first, last, width, terms):
    """Number of valid starting positions with j hits. Endpoints inclusive."""
    chunks = []
    for v in terms:
        step = 10 ** len(v)
        chunks.append(
            np.arange(first + (int(v) - first) % step, last + 1, step, dtype=np.int64)
        )
    wins = np.sort(np.concatenate(chunks))
    assert len(wins) > 0 and np.all(np.diff(wins) > 0)
    end = last - width + 2
    starts = np.maximum(first, wins - width + 1)
    stops = np.minimum(end, wins + 1)
    events = np.concatenate([starts, stops])
    order = events.argsort()
    level = np.cumsum(np.where(order < len(wins), 1, -1))
    mass = np.bincount(level[:-1], weights=np.diff(events[order])).astype(np.int64)
    mass[0] += starts[0] - first + end - stops[-1]
    assert min(mass) >= 0 and sum(mass) == end - first
    return np.trim_zeros(mass, trim="b").tolist()


def gain(face, price, days, fee=0.0025):
    sale = 500 * price
    return sale - face - max(5, sale * fee) - face * 0.02 * days / 365


def row(r, corrections):
    code = r["SECURITY_CODE"]
    board = "K" if code.startswith("688") else "C"
    assert code.startswith(("688", "300", "301"))
    assert (board == "K") == (r["MARKET_TYPE_NEW"] == "科创板")
    sub, pay, listed = [
        r[k][:10] for k in ("APPLY_DATE", "BALLOT_PAY_DATE", "LISTING_DATE")
    ]
    assert sub < pay < listed < "2023-11-01" and listed >= (
        "2019-07-22" if board == "K" else "2020-08-24"
    )
    days = (date.fromisoformat(listed) - date.fromisoformat(pay)).days
    quote = r["local"]
    assert quote["volume"] > 0 and not quote["is_suspended"]
    op, cl, low = r["OPEN_PRICE"], r["CLOSE_PRICE"], quote["low"]
    assert (
        0 < low <= min(op, cl)
        and abs(quote["open"] - op) < 0.0001
        and abs(quote["close"] - cl) < 0.0001
    )
    face = round(r["ISSUE_PRICE"] * 500, 2)
    assert abs(face - r["MZYQ_PAY_FUND"]) < 0.01
    cap = r["ONLINE_APPLY_UPPER"]
    assert cap % 500 == 0 and abs(r["TOP_APPLY_MARKETCAP"] * 1000 - cap) < 0.01
    width = int(min(20, cap // 500))
    first, last = span(r)
    total = last - first + 1
    wins = int(r["ONLINE_ISSUE_NUM"] // 500)
    assert (
        abs(total - r["ONLINE_VA_SHARES"] * 20) < 0.001
        and wins * 500 == r["ONLINE_ISSUE_NUM"]
    )
    rate = wins / total
    assert 0 < width <= 20 and abs(rate * 100 - r["ONLINE_ISSUE_LWR"]) < 1e-8
    terms = digits(r) if code not in corrections else corrections[code]["terms"]
    assert valid(r, terms), code
    masses = counts(first, last, width, terms)
    expected = width * rate
    by_start = sum(i * m for i, m in enumerate(masses)) / sum(masses)
    earnings = {
        k: gain(face, p, days, 0.005 if k == "double" else 0.0025)
        for k, p in zip(MODES, [op, cl, low, quote["open"], op, op], strict=True)
    }
    net = {k: expected * v - (k != "free") for k, v in earnings.items()}
    return {
        "code": code,
        "board": board,
        "name": r["SECURITY_NAME"],
        "sub": sub,
        "pay": pay,
        "listed": listed,
        "price": r["ISSUE_PRICE"],
        "op": op,
        "close": cl,
        "low": low,
        "days": days,
        "face": face,
        "width": width,
        "total": total,
        "wins": wins,
        "rate": rate,
        "expected": expected,
        "byStart": by_start,
        "masses": masses,
        "profit": earnings["open"],
        "net": net,
    }


def load():
    corrections = read(HERE / "corrections.json.gz")
    rows = [
        row(r, corrections)
        for r in read(HERE / "inputs.json.gz") + read(HERE / "extra.json.gz")
        if not r["SECURITY_CODE"].startswith("689")
    ]
    assert len(rows) == len({r["code"] for r in rows}) == 1074
    return sorted(rows, key=lambda r: (r["sub"], r["code"]))


def hac(a):
    a = np.asarray(a, dtype=float)
    e = a - a.mean()
    v = e @ e + 2 * sum((1 - j / 4) * (e[j:] @ e[:-j]) for j in range(1, 4))
    t = a.sum() / math.sqrt(v)
    return float(t), math.erfc(t / math.sqrt(2)) / 2


def holm(p):
    prev = 0
    out = {}
    for i, key in enumerate(sorted(p, key=p.get)):
        prev = min(1, max(prev, (len(p) - i) * p[key]))
        out[key] = prev
    return out


def account(rows, draws):
    cash = np.zeros(RUNS)
    peak = np.zeros(RUNS)
    pnl = np.full(RUNS, -len(rows), dtype=float)
    ever = np.zeros(RUNS, dtype=bool)
    lose = np.zeros(RUNS, dtype=bool)
    ledger = []
    for r in rows:
        idx, lots = draws[r["code"]]
        ever[idx] = True
        if r["profit"] < 0:
            lose[idx] = True
        pnl[idx] += lots * r["profit"]
        ledger.extend(
            [
                (r["pay"], 0, r["code"], r["face"]),
                (r["listed"], 1, r["code"], -r["face"]),
            ]
        )
    for _, _, code, face in sorted(ledger):
        idx, lots = draws[code]
        cash[idx] += face * lots
        peak[idx] = np.maximum(peak[idx], cash[idx])
    assert np.allclose(cash, 0)
    return {
        "lossFree": float((pnl < -len(rows)).mean()),
        "miss": float((~ever).mean()),
        "loss": float((pnl < 0).mean()),
        "hitLoss": float(lose.mean()),
        "extra": float((peak > 10000).mean()),
        "tail": np.quantile(pnl, [0.05, 0.5, 0.95], method="inverted_cdf").tolist(),
        "mc": float(pnl.mean()),
        "peak95": float(np.quantile(peak, 0.95, method="inverted_cdf")),
    }


def summary(rows, draws):
    n = len(rows)
    lots = sum(r["expected"] for r in rows)
    net = {m: sum(r["net"][m] for r in rows) for m in MODES}
    gross = net["free"]
    return dict(
        n=n,
        lots=lots,
        net=net,
        mean=net["open"] / n,
        weighted=gross / lots,
        equal=sum(r["profit"] for r in rows) / n,
        lossShare=sum(r["expected"] for r in rows if r["profit"] < 0) / lots,
        neg=sum(r["profit"] < 0 for r in rows),
        start=sum(r["byStart"] * r["profit"] - 1 for r in rows),
        zero=math.prod(r["masses"][0] / sum(r["masses"]) for r in rows),
        **account(rows, draws),
    )


def run(rows):
    rng = np.random.default_rng(362)
    draws = {}
    for r in rows:
        weights = r["masses"]
        result = np.searchsorted(
            np.cumsum(weights) / sum(weights), rng.random(RUNS), side="right"
        )
        idx = np.flatnonzero(result)
        draws[r["code"]] = (idx, result[idx])
    groups = {}
    for key in LABELS:
        board = [r for r in rows if r["board"] == key[0]]
        chosen = [r for r in board if key[1] == "A" or r["face"] <= 10000]
        months = {
            str(m): 0.0
            for m in pd.period_range(board[0]["sub"], board[-1]["sub"], freq="M")
        }
        for r in chosen:
            months[r["sub"][:7]] += r["net"]["open"]
        t, p = hac(list(months.values()))
        best = sorted(chosen, key=lambda r: -r["net"]["open"])[:3]
        years = sorted({r["sub"][:4] for r in board})
        groups[key] = {
            **summary(chosen, draws),
            "years": {
                y: summary([r for r in chosen if r["sub"].startswith(y)], draws)
                for y in years
            },
            "since": summary([r for r in chosen if r["sub"] >= "2022"], draws),
            "months": months,
            "t": t,
            "p": p,
            "late": sum(r["net"]["open"] for r in chosen if r["sub"] >= "2022"),
            "top": [r["code"] for r in best],
            "trim": sum(r["net"]["open"] for r in chosen if r not in best),
        }
    adjust = holm({k: g["p"] for k, g in groups.items()})
    for k, g in groups.items():
        g["holm"] = adjust[k]
        checks = {
            "次数": g["n"] >= 200,
            "月份": len(g["months"]) >= 30,
            "月度 t": g["t"] >= 3,
            "校正概率": g["holm"] <= 0.05,
            "单次金额": g["mean"] >= 5,
            "后段": g["late"] > 0,
            "去前三": g["trim"] > 0,
            "卖出压力": min(g["net"].values()) > 0,
            "单户净亏": g["loss"] < 0.1,
            "中位数": g["tail"][1] > 0,
            "备用金": k[1] == "A" or g["extra"] < groups[k[0] + "A"]["extra"],
        }
        g["failed"] = [name for name, ok in checks.items() if not ok]
        print(
            k,
            g["n"],
            g["net"],
            g["late"],
            g["tail"],
            g["loss"],
            g["extra"],
            g["failed"],
        )
    return groups


if __name__ == "__main__":
    rows = load()
    write(HERE / "issues.json.gz", rows)
    write(HERE / "results.json.gz", run(rows))
