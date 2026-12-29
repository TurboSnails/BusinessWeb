import unittest

import numpy as np
import pandas as pd
from extract406 import parse
from odd406 import execute, hac, match, net


def candidate(code, shock=0, end=1000, kind="ON", flow=100):
    return {
        "day": 20200102,
        "i": 2,
        "security": code,
        "kind": kind,
        "op": 1000,
        "last": end,
        "flow": flow,
        "base": 0.001,
        "shock": shock,
    }


class Tests(unittest.TestCase):
    def test_parse(self):
        x = bytearray(b" " * 245)
        for i, v in [
            (2, b"2020010196ABCD3F"),
            (24, b"020"),
            (39, b"ON"),
            (52, b"R$"),
            (147, b"00055"),
            (152, b"000000000000000240"),
            (170, b"000000000000240000"),
            (210, b"0000001"),
            (230, b"BRABCDACNOR1"),
        ]:
            x[i : i + len(v)] = v
        self.assertEqual(
            parse(x), ("20200101", "ABCD3.BRABCDACNOR1", "ON", 55, 240, 240000)
        )
        x[24:27] = b"010"
        self.assertIsNone(parse(x))

    def test_boundary(self):
        r = match(
            pd.DataFrame(
                [
                    candidate("A", 0.005),
                    candidate("B", -0.005),
                    candidate("C", 0.001),
                    candidate("D", -0.001),
                ]
            )
        )
        self.assertEqual(list(r.rule), ["E1", "E2"])
        self.assertTrue(r.control.isna().all())

    def test_order(self):
        picks = [candidate(k, 0.006) for k in "FEDCBA"]
        r = match(
            pd.DataFrame(
                picks + [candidate("G", 0.007), candidate("H"), candidate("I")]
            )
        )
        self.assertEqual(list(r.security), list("GABCD"))
        self.assertEqual(list(r.control[:2]), ["H", "I"])
        self.assertTrue(r.control[2:].isna().all())

    def test_caliper(self):
        r = match(
            pd.DataFrame(
                [
                    candidate("A", 0.006),
                    candidate("B", end=1011),
                    candidate("C", flow=301),
                    candidate("D", kind="PN"),
                    candidate("E", end=1010, flow=300),
                ]
            )
        )
        self.assertEqual(r.control.iloc[0], "E")

    def test_match_priority(self):
        r = match(
            pd.DataFrame(
                [
                    candidate("A", 0.01),
                    candidate("B", flow=200),
                    candidate("C", flow=120),
                    candidate("D", end=1001),
                ]
            )
        )
        self.assertEqual(r.control.iloc[0], "C")

    def test_missing(self):
        orders = match(pd.DataFrame([candidate("A", 0.006), candidate("B")]))
        book = pd.DataFrame(
            [(3, "B", 1, 0.1, 0.05), (4, "A", 1, 0.02, 0.03)],
            columns=["i", "security", "fill", "gross", "spread"],
        ).set_index(["i", "security"])
        d = execute(orders, book).iloc[0]
        self.assertAlmostEqual(d["diff"], -0.1)
        self.assertTrue(np.isnan(d.residual))
        self.assertAlmostEqual(d.delay, net(0.02, 1))

    def test_cost(self):
        self.assertEqual(net(0.1, 0), 0)
        self.assertAlmostEqual(net(0.1, 1), 109.835 / 100.15 - 1)

    def test_hac(self):
        x = np.arange(40) / 100
        weights = np.maximum(
            1 - np.abs(np.subtract.outer(np.arange(40), np.arange(40))) / 21, 0
        )
        c = x - x.mean()
        self.assertAlmostEqual(hac(x)["t"], x.sum() / np.sqrt(c @ weights @ c))


if __name__ == "__main__":
    unittest.main()
