import unittest
from collections import Counter
from datetime import date, timedelta

from check273 import decompose
from peer273 import START, allocate, fills, funding, simulate


def ticket(code, leg="M"):
    return {
        "code": code,
        "leg": leg,
        "entry": "2025-01-01",
        "uid": leg + code,
        "cap": 105,
    }


def bar(t="11:30", px=100000, v=100000):
    return [t, px, px + 1, px, px, v]


def row(*bars):
    return [100000, 100000, "ok", bars]


class Replay(unittest.TestCase):
    def test_merge(self):
        orders, logs = allocate(
            [ticket("1"), ticket("2"), ticket("a", "N")],
            {},
            2,
            {"1": "abc", "2": "ade"},
        )
        self.assertEqual(logs[1]["bonds"]["a"], "merge")
        self.assertEqual(orders[0]["status"], "occupied")
        self.assertEqual(orders[1]["parents"], ["1", "2"])
        self.assertEqual(len(orders), 6)

    def test_no_recycle(self):
        orders, logs = allocate(
            [ticket("1"), ticket("2"), ticket("3")], {"a", "1"}, 1, {"2": "abc"}
        )
        self.assertEqual([o["status"] for o in logs], ["occupied", "reserved", "cash"])
        self.assertEqual(logs[1]["bonds"]["a"], "conflict")
        self.assertEqual([o["code"] for o in orders], ["b", "c"])

    def test_no_fill(self):
        for bars in [
            [bar(), bar()],
            [bar(px=120000)],
            [bar("14:00")],
            [bar(v=999)],
            [bar(px=105000)],
        ]:
            self.assertFalse(
                fills(
                    row(*bars),
                    "d",
                    100,
                    100,
                    130000 if bars[0][1] == 120000 else 105000,
                )
            )
        self.assertFalse(fills(row(bar(px=80000)), "d", 100, 100))

    def test_price(self):
        b = fills(row(bar(v=2099)), "d", 100, 100, 100001)[0]
        self.assertEqual((b["price"], b["qty"]), (100001, 20))
        self.assertEqual(fills(row(bar()), "d", 100, 100)[0]["price"], 100000)

    def test_partial(self):
        q = row(bar("10:30"), bar(v=1200), bar("14:00", v=2000))
        self.assertEqual([z["qty"] for z in fills(q, "d", 80, 100)], [10, 20])
        self.assertEqual([z["qty"] for z in fills(q, "d", 80, 100, late=True)], [80])

    def test_exit(self):
        days = [str(date(2025, 1, 1) + timedelta(i)) for i in range(16)]
        tape = {d: row() for d in days}
        tape[days[0]] = row(bar(v=3000))
        tape[days[5]] = row(bar(v=1000))
        data = {"days": days, "tickets": [ticket("a")], "tape": {"a": tape}}
        b = simulate(data, "NMR", 100)
        o = b["orders"][0]
        self.assertEqual(
            (o["remaining"], o["residual"], o["delay"]), (20, 2000000000, 10)
        )
        self.assertEqual(b["nav"][-1][-1], START - 30 * 100001 * 1003 + 997000000)
        self.assertAlmostEqual(funding(o), 100001 * 1003 * 350 * 0.02 / 365)
        tape[days[6]] = row(bar("10:30"))
        second = simulate(data, "NMR", 100)["orders"][0]
        self.assertEqual(
            (second["qty"], second["remaining"], second["delay"]), (30, 0, 1)
        )

    def test_parts(self):
        for a, b in [
            (Counter(M=5, Mcost=100), Counter(B=3, Bcost=10)),
            (Counter(), Counter(B=-3, Bcost=11)),
        ]:
            z = decompose(a, b)
            self.assertAlmostEqual(
                z["equal"] + z["extraM"] + z["extraB"], (a["M"] - b["B"]) / 1e6
            )


if __name__ == "__main__":
    unittest.main()
