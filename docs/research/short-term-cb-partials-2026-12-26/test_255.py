import unittest

from input255 import DS, HERE, IX, m
from replay255 import UNIT, execute, run


def row(label, vol, price=100000):
    return (label, price, price, price, price, vol, "ok")


def ticket(d, k="110000"):
    return {
        "uid": "M" + k,
        "base": d,
        "entry": d,
        "code": k,
        "leg": "M",
        "cap": 100.0,
        "size": 10,
    }


class Tests(unittest.TestCase):
    def setUp(self):
        i = IX["2024-03-04"]
        self.days = DS[i : i + 16]
        self.prev = DS[i - 1]
        self.key = "110000"
        self.quotes = {
            self.key: {d: [100, 100, 500000] for d in [self.prev, *self.days]}
        }
        self.tape = [ticket(self.days[0])]
        self.bars = {(self.key, self.days[0]): [row("11:30", 500000)]}

    def replay(self):
        return run(self.tape, self.days, "M", self.quotes, self.bars, 100)

    def test_lot_floor(self):
        x = execute(
            [row("10:45", 999), row("11:00", 1999), row("11:15", 2999)],
            "d",
            100,
            200,
            100,
            100000,
        )
        self.assertEqual([p["qty"] for p in x], [10, 20])

    def test_time(self):
        r = [row(t, 5000) for t in ["10:30", "11:30", "14:00", "16:00"][:3]]
        self.assertEqual(len(execute(r, "d", 100, 1000, 100, 100000)), 1)
        self.assertEqual(len(execute(r, "d", 100, 1000, 100)), 2)
        self.assertEqual(len(execute(r, "d", 100, 1000, 100, later=True)), 3)

    def test_proxy_cap(self):
        t = ("11:30", 100000, 100001, 100000, 100000, 10000, "ok")
        self.assertFalse(execute([t], "d", 100, 100, 100, 100000))
        self.assertEqual(execute([t], "d", 100, 100, 100, 100001)[0]["price"], 100001)
        self.assertEqual(execute([t], "d", 100, 100, 100)[0]["price"], 100000)

    def test_locked_price(self):
        self.assertFalse(
            execute([row("11:30", 5000, 120000)], "d", 100, 100, 100, 120000)
        )
        self.assertFalse(execute([row("11:30", 5000, 80000)], "d", 100, 100, 100))

    def test_no_lookahead(self):
        failed = self.replay()["orders"][0]
        self.bars[self.key, self.days[5]] = [row("11:30", 500000)]
        cleared = self.replay()["orders"][0]
        self.assertEqual(failed["buys"], cleared["buys"])
        self.assertEqual(failed["remaining"], 990)
        self.assertEqual(failed["delay"], 10)
        self.assertEqual(failed["pnl"], -failed["cost"])
        self.assertEqual(failed["residual"], 99000 * UNIT)
        self.assertEqual(cleared["remaining"], 0)

    def test_split_sale_and_mark(self):
        self.bars[self.key, self.days[5]] = [row("11:30", 5000), row("14:00", 5000)]
        self.bars[self.key, self.days[6]] = [row("10:30", 90000)]
        self.tape.append(ticket(self.days[6]))
        b = self.replay()
        o = b["orders"][0]
        self.assertEqual([p["qty"] for p in o["sales"]], [50, 50, 890])
        self.assertEqual(b["orders"][1]["status"], "occupied")
        self.assertEqual(b["nav"][5][2], 89000 * UNIT)
        self.assertEqual(b["nav"][5][1], 1000000 * UNIT - o["cost"] + 9970 * UNIT)
        self.assertEqual(o["pnl"], -594 * UNIT)

    def test_cash_reservations(self):
        for j in range(1, 11):
            k = str(110000 + j)
            self.tape.append(ticket(self.days[0], k))
            self.quotes[k] = self.quotes[self.key]
        b = self.replay()
        self.assertEqual(b["orders"][-1]["status"], "cash")
        self.assertEqual(sum(r["status"] == "miss" for r in b["orders"]), 9)

    def test_attribution(self):
        results = m.read(HERE / "results.json")
        audit = m.read(HERE / "audit.json")
        self.assertEqual(audit["verified"]["accounts"], 44)
        for div, bridge in audit["bridge"].items():
            delta = (
                results["2023-09-18_60_" + div]["NMR"]["profit"]
                - results["2023-09-18_60_0"]["NMR"]["profit"]
            )
            self.assertAlmostEqual(
                sum(bridge[k] for k in ("lost", "gained", "quantity", "exit")), delta
            )
        for z in results.values():
            for leg, incr in z["NMR"]["increment"].items():
                self.assertAlmostEqual(
                    incr, z["NMR"]["profit"] - z["NMR".replace(leg, "")]["profit"]
                )
