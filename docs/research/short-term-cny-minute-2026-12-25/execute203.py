"""Order-by-order reconstruction. Price in mills, accounts in fen, size in lots."""

from dataclasses import asdict, dataclass, field
from datetime import date
from statistics import mean, median

from data203 import HERE, TAPE, B, M, audit, daily, issue, read, write


@dataclass(frozen=True)
class Config:
    cash: int = 100_000_000
    bp: int = 10
    percent: int = 5
    delay: bool = False
    vwap: bool = False


CASES = {
    "main": Config(),
    "thin": Config(percent=1),
    "double": Config(bp=20),
    "large": Config(cash=10**9),
    "delay": Config(delay=True),
    "vwap": Config(vwap=True),
}


@dataclass
class Book:
    cash: int
    holdings: dict = field(default_factory=lambda: {B: 0, M: 0})
    due: dict = field(default_factory=dict)

    def value(self, px, d):
        return (
            self.cash
            + sum(self.due.values())
            + sum(n * 10 * px[k][d][1] for k, n in self.holdings.items() if n)
        )

    def accrue(self, d, div):
        for k, n in self.holdings.items():
            if n and d in div[k]:
                ticks, pay = div[k][d]
                self.due[pay] = self.due.get(pay, 0) + ticks * 10 * n


def fee(amount, bp):
    return max(500, (amount * bp + 5000) // 10000) if amount else 0


def plan_size(cash, limit, bp):
    return max(0, cash - 5000) * 10000 // (limit * 10 * (10000 + bp))


def quantity(remaining, time_left):
    return min(10_000, (remaining + time_left - 1) // time_left)


def match(bar, buy, qty, limit, edge, cfg):
    flag = issue(bar)
    if flag or not qty:
        return 0, 0, flag or "done"
    _, h, l, _, v, amount = bar
    if (buy and (h > limit or h >= edge)) or (not buy and (l < limit or l <= edge)):
        return 0, 0, "limit"
    n = min(qty, v * cfg.percent // 10000)
    if not n:
        return 0, 0, "capacity"
    price = h if buy else l
    if cfg.vwap:
        mid = (10 * amount + (v - 1 if buy else 0)) // v
        price = min(h, max(l, mid))
    return n, price, "partial" if n < qty else "full"


def block(book, tape, k, d, buy, prev, cfg):
    bars = tape[k][d]
    aid = "09:35" if buy and cfg.delay else "14:46" if buy else "14:34"
    start = int(aid[-2:])
    stamp = lambda m: aid[:3] + str(m).zfill(2)
    edge = (prev * (11 if buy else 9) + 5) // 10
    ref = bars[aid]
    old = book.cash
    out = {
        "day": d,
        "code": k,
        "buy": buy,
        "reference": aid,
        "edge": edge,
        "cash_in": old,
        "ref_issue": issue(ref),
        "clips": [],
        "position_before": book.holdings[k],
    }
    price = ref[3]
    limit = (
        min(edge, (price * 101 + 99) // 100) if buy else max(edge, price * 99 // 100)
    )
    initial = (
        plan_size(old, limit, cfg.bp)
        if buy and not out["ref_issue"]
        else 0
        if buy
        else book.holdings[k]
    )
    left = initial
    total = cost = 0
    if not out["ref_issue"]:
        for offset in range(1, 11):
            t = stamp(start + offset)
            q = quantity(left, 11 - offset)
            n, p, why = match(bars[t], buy, q, limit, edge, cfg)
            value = n * p * 10
            charge = fee(value, cfg.bp)
            book.cash += (-value if buy else value) - charge
            book.holdings[k] += n if buy else -n
            assert book.cash >= 0 and book.holdings[k] >= 0
            total += value
            cost += charge
            left -= n
            out["clips"].append(
                {
                    "time": t,
                    "requested": q,
                    "filled": n,
                    "price": p,
                    "fee": charge,
                    "why": why,
                    "cash_after": book.cash,
                }
            )
    return dict(
        out,
        limit=limit if not out["ref_issue"] else None,
        planned=initial,
        filled=initial - left,
        nominal=total,
        fee=cost,
        cash_out=book.cash,
    )


class Market:
    def __init__(self):
        self.ds, self.events, _, self.px, actions = daily()
        self.tape = read(TAPE)
        self.div = {
            k: {
                x["ex"]: (round(x["per10"] * 100), x["pay"])
                for x in actions[k]["dividends"]
            }
            for k in [B, M]
        }
        self.splits = {k: {r["date"] for r in actions[k]["splits"]} for k in [B, M]}
        self.lookup = {d: i for i, d in enumerate(self.ds)}

    def start(self, cfg, d):
        n, c = divmod(cfg.cash, 10 * self.px[B][d][1])
        return Book(c, {B: n, M: 0})

    def trade(self, book, d, k, buy, cfg):
        prev = (
            self.px[k][self.ds[self.lookup[d] - 1]][1]
            - self.div[k].get(d, (0, None))[0]
        )
        return block(book, self.tape, k, d, buy, prev, cfg)

    def begin(self, book, d):
        assert not any(n and d in self.splits[k] for k, n in book.holdings.items())
        book.accrue(d, self.div)

    def close(self, book, d, log):
        book.cash += book.due.pop(d, 0)
        assert all(day > d for day in book.due)
        nav = book.value(self.px, d)
        log.append(
            [
                d,
                nav,
                book.cash,
                sum(book.due.values()),
                book.holdings[B],
                book.holdings[M],
            ]
        )
        return nav


def episode(m, book, event, cfg, log):
    i = m.lookup[event["start"]]
    assert event["end"] == m.ds[i + 6] and not book.holdings[M]
    assert all(d not in m.div[k] for d in m.ds[i + 1 : i + 7] for k in [M, B])
    orders = []
    shadow = Book(book.cash, book.holdings.copy(), book.due.copy())
    pending = None
    for j in range(13):
        d = m.ds[i + j]
        for state in (book, shadow):
            m.begin(state, d)
        if j == 0:
            capital = book.value(m.px, d)
            base_idle = shadow.cash + sum(shadow.due.values())
        if pending:
            orders.append(m.trade(book, d, pending, True, cfg))
            pending = None
        if j == 0 or j == 6 or (6 < j <= 11 and book.holdings[M]):
            sell, buy = (B, M) if j == 0 else (M, B)
            orders.append(m.trade(book, d, sell, False, cfg))
            if cfg.delay:
                pending = buy
            else:
                orders.append(m.trade(book, d, buy, True, cfg))
        nav = m.close(book, d, log)
        ref = m.close(shadow, d, [])
        if j == int(cfg.delay):
            entry = book.holdings.copy()
            idle = book.cash + sum(book.due.values())
        if j == 6:
            original = (nav - ref) / capital
            remain = book.holdings[M]
        if j >= 6 and (not book.holdings[M] or j >= 11) and not pending:
            break
    assert len(orders) >= 4
    stock = m.px[M][event["start"]][1] * 10 * entry[M]
    mid, base = [
        m.px[k][event["end"]][1] / m.px[k][event["start"]][1] - 1 for k in (M, B)
    ]
    assert abs(mid - base - event["gross"]) < 1e-12

    def slip(o, mark):
        return (m.px[o["code"]][mark][1] * 10 * o["filled"] - o["nominal"]) * (
            1 if o["buy"] else -1
        )

    entry_cost = sum(o["fee"] for o in orders[:2])
    exit_orders = [o for o in orders[2:] if o["day"] == event["end"]]
    exit_cost = sum(o["fee"] for o in exit_orders)
    s0 = sum(slip(o, event["start"]) for o in orders[:2])
    s1 = sum(slip(o, event["end"]) for o in exit_orders)
    assert (
        stock + entry[B] * 10 * m.px[B][event["start"]][1] + idle
        == capital + s0 - entry_cost
    )
    parts = {
        "style": stock * (mid - base) / capital,
        "flat": -(idle - base_idle) * base / capital,
        "timing": (s0 * (1 + base) + s1) / capital,
        "cost": -(entry_cost * (1 + base) + exit_cost) / capital,
    }
    assert abs(sum(parts.values()) - original) < 1e-12
    delta = (nav - ref) / capital
    parts["tail"] = delta - original
    return {
        "start": event["start"],
        "exit": event["end"],
        "finish": d,
        "capital": capital,
        "active": nav,
        "passive": ref,
        "original": original,
        "net": delta,
        "residual": remain,
        "left": book.holdings[M],
        "weight": stock / capital,
        "idle": idle / capital,
        "base_idle": base_idle / capital,
        "parts": parts,
        "fees": sum(x["fee"] for x in orders),
        "orders": orders,
    }


def stats(rows):
    z = [r["net"] for r in rows]
    return {
        "n": len(z),
        "mean": mean(z),
        "median": median(z),
        "wins": sum(x > 0 for x in z),
        "worst": min(z),
        "trim": mean(sorted(z)[:-2]),
        "weight": mean(r["weight"] for r in rows),
        "idle": mean(r["idle"] for r in rows),
        "residual": sum(bool(r["residual"]) for r in rows),
        "left": sum(bool(r["left"]) for r in rows),
        "parts": {k: mean(r["parts"][k] for r in rows) for k in rows[0]["parts"]},
        "original": mean(r["original"] for r in rows),
        "fees": mean(r["fees"] / 100 for r in rows),
    }


def independent(m, cfg):
    rows = []
    for event in m.events:
        book = m.start(cfg, m.ds[m.lookup[event["start"]] - 1])
        rows.append(episode(m, book, event, cfg, []))
    return rows


def wealth(log, initial):
    peak = initial
    dd = 0.0
    for row in log:
        peak = max(peak, row[1])
        dd = min(dd, row[1] / peak - 1)
    years = (
        date.fromisoformat(log[-1][0]) - date.fromisoformat(log[0][0])
    ).days / 365.25
    return {
        "start": log[0][0],
        "end": log[-1][0],
        "nav": log[-1][1] / 100,
        "dd": dd,
        "cagr": (log[-1][1] / initial) ** (1 / years) - 1,
    }


def continuous(m):
    cfg = Config()
    active, base = [m.start(cfg, m.ds[0]) for _ in range(2)]
    logs = [[], []]
    rows = []
    events = {r["start"]: r for r in m.events}
    exits = {r["end"] for r in m.events}
    passive = []
    for d in m.ds:
        if d in events:
            r = episode(m, active, events[d], cfg, logs[0])
            rows.append(r)
            if r["left"]:
                break
        elif not logs[0] or d > logs[0][-1][0]:
            m.begin(active, d)
            m.close(active, d, logs[0])
    for d in m.ds[: len(logs[0])]:
        m.begin(base, d)
        if d in exits:
            passive.append(m.trade(base, d, B, True, cfg))
        m.close(base, d, logs[1])
    assert all([r[0] for r in log] == m.ds[: len(log)] for log in logs)
    for r in rows:
        lo = m.lookup[r["start"]] - 1
        hi = m.lookup[r["finish"]]
        r["live_diff"] = (
            logs[0][hi][1] / logs[0][lo][1] - logs[1][hi][1] / logs[1][lo][1]
        )
    a, b = [wealth(log, cfg.cash) for log in logs]
    return {
        "active": a,
        "passive": b,
        "spread": a["cagr"] - b["cagr"],
        "windows": stats(rows),
        "live": mean(r["live_diff"] for r in rows),
        "wins": sum(r["live_diff"] > 0 for r in rows),
        "complete": not rows[-1]["left"],
        "active_fees": sum(r["fees"] for r in rows) / 100,
        "passive_fees": sum(o["fee"] for o in passive) / 100,
    }, {"active": rows, "passive": passive, "logs": logs}


def checks(m):
    qa = audit(m.tape)
    for k in [B, M]:
        qa[k]["first_positive_diff"] = sum(
            abs(next(x[0] for x in bars.values() if x[4]) - m.px[k][d][0]) > 1
            for d, bars in m.tape[k].items()
        )
    tail = []
    for ev in m.events:
        for which, legs in [("start", [B, M]), ("end", [M, B])]:
            d = ev[which]
            for k in legs:
                p = m.tape[k][d]["15:00"]
                qty = 100000000 // (10 * m.px[k][d][1]) * 100
                tail.append(
                    {
                        "day": d,
                        "code": k,
                        "shares": qty,
                        "close": m.px[k][d][1],
                        "volume": p[4],
                        "ratio": qty / p[4] if p[4] else None,
                        "avg": p[5] * 10 / p[4] if p[4] else None,
                    }
                )
    return {
        "quotes": qa,
        "close_minute": tail,
        "zero": sum(not x["volume"] for x in tail),
        "over_5": sum(not x["volume"] or x["ratio"] > 0.05 for x in tail),
        "over_100": sum(not x["volume"] or x["ratio"] > 1 for x in tail),
    }


def main():
    m = Market()
    runs = {k: independent(m, cfg) for k, cfg in CASES.items()}
    report = {k: stats(v) for k, v in runs.items()}
    cont, book = continuous(m)
    old = [e["net"] for e in m.events]
    result = {
        "cases": report,
        "settings": {k: asdict(v) for k, v in CASES.items()},
        "continuous": cont,
        "synchronous": {
            "mean": mean(old),
            "wins": sum(x > 0 for x in old),
            "trim": mean(sorted(old)[:-2]),
        },
    }
    write(HERE / "results.json", result)
    write(HERE / "orders.json.gz", {"annual": runs, "continuous": book})
    write(HERE / "audit.json", checks(m))
    print(cont)
    print(result["synchronous"])


if __name__ == "__main__":
    main()
