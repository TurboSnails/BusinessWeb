"""Form new listings and same-day peers. Apply the same fill logic to both sides."""

import datetime as dt
import gzip
import json
import math
import sys
from collections import Counter

import pandas as pd
from fetch195 import CUT, HERE, SNAP, save

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import store

CALLS = HERE.parent / "full-rebacktest-2026-12-22/alt/inputs/cb-redemption-notices.json"
START = "2018-01-01"
END = "2023-09-15"
NEW = "2022-08-01"
RULES = ("A5", "D5", "W5", "P5", "H5", "R10")
FEE = 0.0015
TICKET = 100000
Q = HERE / "quotes.json.gz"


def calendar():
    cut = min(store.lockbox_start("cn"), pd.Timestamp(CUT) + dt.timedelta(days=1))
    z = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date"],
        filters=[("date", ">=", pd.Timestamp("2017-06-01")), ("date", "<", cut)],
    )
    ds = pd.DatetimeIndex(z.date.unique()).sort_values().strftime("%F").tolist()
    assert ds[-1] == CUT
    return ds


def decode(col, scale):
    n = 0
    for x in col:
        if x is not None:
            n += x
        yield n / scale if x is not None else None


def east(snapshot, info, cut=CUT):
    daily = {}
    for code, r in info.items():
        cols = snapshot["cb_daily_cols"].get(code)
        daily[code] = {}
        if not cols:
            continue
        t = 0
        for inc, close, prem in zip(
            cols["d"], decode(cols["c"], 1000), decode(cols["r"], 100), strict=True
        ):
            t += inc
            d = snapshot["dates"][t]
            if d > cut:
                break
            if d < r["listed"] or close is None or close <= 0:
                continue
            value = (
                close / (1 + prem / 100) if prem is not None and prem > -100 else None
            )
            daily[code][d] = (close, value)
    return daily


def valid(q):
    return q and min(q) > 0


def flag(day, q, em):
    if not valid(q):
        return "missing_sina"
    if not em or not em[1] or em[1] <= 0:
        return "missing_parity"
    if abs(q[1] / em[0] - 1) > 0.005:
        return "close_conflict"
    return "ok"


def peers(book, code, others):
    px, v = book[code]
    a = sorted(others, key=lambda k: (abs(book[k][1] - v), k))[:5]
    b = sorted(
        others, key=lambda k: ((book[k][1] - v) ** 2 + (book[k][0] - px) ** 2, k)
    )[:5]
    return a, b


def assign(day, op, close, mid):
    cheaply = close <= mid * 0.97 + 1e-10
    return [
        k
        for k, v in zip(
            RULES,
            [
                True,
                cheaply,
                cheaply and close < op,
                close < 100,
                day >= NEW and close >= 157.299,
                True,
            ],
            strict=True,
        )
        if v
    ]


def limit(prev, side):
    return math.floor(prev * (1.2 if side == "buy" else 0.8) * 1000 + 0.5 + 1e-8) / 1000


def ticket(ref):
    cap = math.floor(ref * 1050 + 1e-8) / 1000
    units = math.floor(TICKET / (cap * (1 + FEE) * 10)) * 10
    return cap, units


def ret(buy, sell, fee=FEE):
    return sell * (1 - fee) / (buy * (1 + fee)) - 1


class Market:
    def __init__(
        self, *, start=START, end=END, cut=CUT, quotes=Q, days=None, n=762, prefix=""
    ):
        self.start, self.n, self.prefix = start, n, prefix
        snap = json.loads(gzip.decompress(SNAP.read_bytes()))
        self.days = calendar() if days is None else days
        self.ix = {d: i for i, d in enumerate(self.days)}
        calls = json.loads(CALLS.read_text())["data"]
        self.info = {}
        for r in snap["cb_list"]:
            k = r["SECURITY_CODE"]
            if (
                k.startswith("404")
                or not r["LISTING_DATE"]
                or r["LISTING_DATE"][:10] > end
            ):
                continue
            self.info[k] = {
                "listed": r["LISTING_DATE"][:10],
                "issue": r["VALUE_DATE"][:10],
                "size": r["ACTUAL_ISSUE_SCALE"],
                "call": (calls.get(k) or [None])[0],
            }
        self.em = east(snap, self.info, cut)
        raw = json.loads(gzip.decompress(quotes.read_bytes()))
        self.q = {
            k: {d: (o, c, v) for d, o, c, v in values} for k, values in raw.items()
        }
        for k, values in raw.items():
            assert len(self.q[k]) == len(values)
            assert all(self.info[k]["listed"] <= d <= cut for d in self.q[k])

    def signals(self):
        listings = sorted(
            (r["listed"], k) for k, r in self.info.items() if r["listed"] >= self.start
        )
        assert len(listings) == self.n
        events = []
        for d, k in listings:
            z = {"date": d, "code": k, "size": self.info[k]["size"]}
            events.append(z)
            q = self.q.get(k, {}).get(d)
            em = self.em[k].get(d)
            z["status"] = flag(d, q, em)
            if z["status"] != "ok":
                continue
            book = {k: (q[1], em[1])}
            t = self.ix[d]
            lo = (dt.date.fromisoformat(d) - dt.timedelta(days=300)).strftime("%F")
            for c, r in self.info.items():
                if (
                    r["listed"] > self.days[t - 20]
                    or r["issue"] < lo
                    or (r["call"] and r["call"] <= d)
                ):
                    continue
                other = self.q.get(c, {}).get(d)
                alt = self.em[c].get(d)
                if flag(d, other, alt) == "ok":
                    book[c] = (other[1], alt[1])
            z["pool"] = len(book) - 1
            if len(book) < 6:
                z["status"] = "thin"
                continue
            a, b = peers(book, k, set(book) - {k})
            mid = sorted(book[c][0] for c in a)[2]
            z.update(
                op=q[0],
                close=q[1],
                value=em[1],
                median=mid,
                discount=q[1] / mid - 1,
                rules=assign(d, q[0], q[1], mid),
                a=a,
                b=b,
                levels={c: book[c] for c in sorted(set(a + b))},
            )
        return events

    def trade(self, k, d, ten=False, delay=0, *, unlimited=False):
        days = self.days
        enter = self.ix[d] + 1 + delay
        exit_at = enter + (10 if ten else 5)
        assert exit_at + 10 < len(days)
        data = self.q[k]
        col = int(ten)
        prev = data[d][1]
        for i in range(self.ix[d] + 1, enter):
            if valid(data.get(days[i])):
                prev = data[days[i]][1]
        cap, qty = ticket(prev)
        day = days[enter]
        q = data.get(day)
        px = q[col] if valid(q) else None
        result = {
            "code": k,
            "buy_day": day,
            "ref": prev,
            "cap": cap,
            "quote": px,
            "qty": 0,
            "gross": 0.0,
            "net": 0.0,
            "stress": 0.0,
        }
        if px is None:
            return result | {"status": "missing"}
        if day >= NEW and px >= limit(prev, "buy") - 1e-9:
            return result | {"status": "up"}
        if px > cap + 1e-9 and not unlimited:
            return result | {"status": "over"}
        marks = []
        for i in range(enter, exit_at + 11):
            s = days[i]
            p = data.get(s)
            if (
                i >= exit_at
                and valid(p)
                and (s < NEW or p[col] > limit(prev, "sell") + 1e-9)
            ):
                end = p[col]
                status = "filled" if i == exit_at else "late"
                break
            if valid(p):
                prev = p[1]
            marks.append(prev)
        else:
            end = 0.0
            status = "zero"
            marks.pop()
        result.update(
            status=status,
            sell_day=s,
            qty=qty,
            wait=i - exit_at,
            sell=end,
            gross=end / px - 1,
            net=ret(px, end),
            stress=ret(px, end, 2 * FEE),
            marks=marks,
        )
        assert len(marks) == i - enter and qty > 0
        return result

    def run(self):
        events = self.signals()
        for z in events:
            if z["status"] != "ok":
                continue
            for fld, ten in [("five", False), ("ten", True)]:
                z[fld] = {
                    step: {
                        c: self.trade(c, z["date"], ten, delay)
                        for c in [z["code"], *z["levels"]]
                    }
                    for delay, step in enumerate(("main", "later"))
                }
        print(Counter(z["status"] for z in events))
        save(HERE / (self.prefix + "events.json.gz"), events)
        (HERE / (self.prefix + "calendar.json")).write_text(
            json.dumps(self.days) + "\n"
        )
        return events


if __name__ == "__main__":
    Market().run()
