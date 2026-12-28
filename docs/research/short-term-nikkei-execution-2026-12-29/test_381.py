import json
import unittest
from types import SimpleNamespace

from study381 import HERE, capacity, lot, screen, trade


def market():
    days = list(range(31))
    return SimpleNamespace(
        days=days,
        idx={i: i for i in days},
        closed=set(),
        bars={"x": {"60": {i: [999, 1001, 1000, 20000000] for i in days}}},
        p={"x": [(None, 1000)] * len(days)},
        limits={"x": [(900, 1100)] * len(days)},
    )


def go(m, mode="close"):
    return trade(m, "x", {"entry": 1}, 100000, mode)


class Tests(unittest.TestCase):
    def test_lots(self):
        self.assertEqual(lot(100000, 1000), 99900)
        self.assertEqual(capacity(9999), 0)
        self.assertEqual(capacity(10000), 100)

    def test_fees(self):
        self.assertAlmostEqual(go(market())["gain"], 0.1998)

    def test_gap(self):
        m = market()
        m.bars["x"]["60"].pop(1)
        self.assertEqual(go(m)["gain"], 0)
        self.assertGreater(go(m, "unlimited")["n"], 0)

    def test_no_fill(self):
        m = market()
        m.bars["x"]["60"][1][1] = 999
        self.assertEqual(go(m)["n"], 0)

    def test_partial(self):
        m = market()
        m.bars["x"]["60"][1][-1] = 17000
        self.assertEqual(go(m)["n"], 100)
        self.assertAlmostEqual(go(m)["gain"], 0.0002)

    def test_halt(self):
        m = market()
        m.closed.add(("x", 6))
        self.assertEqual(go(m)["fills"], [[7, 99900, 1000]])

    def test_split_sale(self):
        m = market()
        m.bars["x"]["60"][6][-1] = 19000
        self.assertEqual(go(m)["fills"], [[6, 100, 1000], [7, 99800, 1000]])

    def test_mark(self):
        m = market()
        m.closed = {("x", j) for j in range(6, 27)}
        self.assertEqual(go(m)["left"], 99900)

    def test_price_directions(self):
        m = market()
        self.assertLess(go(m, "good")["gain"], go(m)["gain"])
        self.assertGreater(go(m, "bad")["gain"], go(m)["gain"])

    def test_strict_capacity(self):
        day = {1: [0, 0, 0, 10000], 2: [0, 0, 0, 10000]}
        bar = {1: [0, 0, 0, 10000], 2: [0, 0, 0, 9999]}
        r = screen([(100, [1, 2]), (100, [1, 3])], {"240": day, "5": bar})["5"]
        self.assertEqual(
            (r["n"], r["full"]["over1"], r["bar"]["over1"], r["bar"]["over100"]),
            (1, 0, 1, 0),
        )

    def test_archive(self):
        funds = json.loads((HERE / "results.json").read_text())
        self.assertEqual(
            sum(x["A"]["100000"]["volume"]["5"]["n"] for x in funds.values()), 226
        )
        for x in funds.values():
            self.assertFalse(x["B"]["watch"])
            self.assertLess(x["B"]["trim"], 0)
            for methods in x["A"].values():
                self.assertEqual(methods["methods"]["close"]["high"]["pending"], 0)


if __name__ == "__main__":
    unittest.main()
