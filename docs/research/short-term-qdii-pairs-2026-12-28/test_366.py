import unittest
from types import SimpleNamespace

from pairs366 import account, base, execute, infer, paired, signal


class Cases(unittest.TestCase):
    def setUp(self):
        self.m = SimpleNamespace(
            days=[f"2022-07-{i:02d}" for i in range(1, 29)],
            p={"159941": [(2000, 2000)] * 4 + [(500, 500)] * 24},
            limits={"159941": [(1800, 2200)] * 4 + [(450, 550)] * 24},
            closed=set(),
        )
        self.amount = {"b": [5] * 28, "a": [5] * 28}

    def test_equal(self):
        r = signal(20, self.m, ("b", "a"), {"a": {20: ["x"]}, "b": {}}, self.amount)
        self.assertEqual((r["default"], r["pick"]), ("a", "b"))

    def test_no_future(self):
        self.amount["b"][21:] = [100] * 7
        self.amount["a"][0] = 0
        self.assertEqual(
            signal(20, self.m, ("b", "a"), {"a": {}, "b": {20: ["x"]}}, self.amount)[
                "default"
            ],
            "a",
        )

    def test_same(self):
        self.assertEqual(
            signal(20, self.m, ("b", "a"), {"a": {}, "b": {}}, self.amount), 0
        )
        self.assertEqual(
            signal(20, self.m, ("b", "a"), {"a": {20: 1}, "b": {20: 1}}, self.amount), 2
        )

    def test_split(self):
        r = execute(self.m, "159941", 0, 1, 0)
        self.assertEqual(r["gross"], 0)
        self.assertAlmostEqual(r["net"], 100 * (499 * 4 * 999 / (2001 * 1001) - 1))

    def test_halt(self):
        self.m.closed = {("159941", self.m.days[6])}
        self.assertEqual(execute(self.m, "159941", 0, 1, 0)["late"], 1)
        self.assertEqual(execute(self.m, "159941", 5, 1, 0)["status"], "cash")

    def test_unclosed(self):
        self.m.closed = {("159941", d) for d in self.m.days[6:]}
        self.assertEqual(execute(self.m, "159941", 0, 1, 0)["status"], "marked")

    def test_no_switch(self):
        x = execute(self.m, "159941", 0, 0, 0)
        y = execute(self.m, "159941", 0, 1, 0)
        r = paired({"default": "x", "pick": "x", "warn": "y"}, {"x": x, "y": y})
        self.assertEqual(r["diff"], 0)
        self.assertGreater(r["pair"], 0)

    def test_account(self):
        x = execute(self.m, "159941", 0, 0, 0)
        rows = [
            {"date": self.m.days[k], "pick": "x", "default": "x", "legs": {"x": x}}
            for k in (0, 1, 6)
        ]
        r = account(rows)
        self.assertEqual(r["plans"], 2)
        self.assertEqual(r["paths"][0]["qty"], [49900, 49900])
        self.assertEqual(r["diff"], 0)

    def test_null(self):
        self.assertEqual(infer([{"i": 1, "diff": 0}], 60, 1, 366)["p"], 1.0)

    def test_multiple(self):
        p = [{"p": 0.01}, {"p": 0.011}, {"p": 0.4}]
        base.holm(dict(enumerate(p)))
        self.assertEqual([r["holm"] for r in p], [0.03, 0.03, 0.4])


if __name__ == "__main__":
    unittest.main()
