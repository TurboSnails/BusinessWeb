import itertools
import json
import unittest

import numpy as np

import audit357 as a
import reserve357 as m


class Checks(unittest.TestCase):
    def test_exact_boundary_and_same_day(self):
        events = [(2, {(3,): 1}), (3, {(4,): 1}), (4, {(7,): 1})]
        self.assertEqual(m.first(events, 1), [[0, 0, 0], [1, 1, 1], [0, 0, 0]])
        self.assertEqual(m.first(events, 2), [[0, 0, 0]] * 3)
        self.assertEqual(m.first([(2, {(3,): 1}), (4, {(7,): 1})], 1)[1][0], 0)

    def test_fully_enumerated(self):
        events = [
            (1, {(): 0.2, (4,): 0.3, (3, 5): 0.5}),
            (2, {(): 0.4, (3,): 0.6}),
            (3, {(): 0.75, (7, 7, 7): 0.25}),
            (5, {(): 0.5, (6,): 0.5}),
        ]
        for k in m.LIMITS:
            totals = np.zeros((4, 3))
            point = np.zeros(4)
            for path in itertools.product(*(d.items() for _, d in events)):
                w = np.prod([v for _, v in path])
                crossed = False
                for i, (day, _) in enumerate(events):
                    old = sum(x >= day for ends, _ in path[:i] for x in ends)
                    new = len(path[i][0])
                    if old + new > k:
                        point[i] += w
                        if not crossed:
                            totals[i] += np.array([1, old, new]) * w
                        crossed = True
            np.testing.assert_allclose(m.first(events, k), totals)
            np.testing.assert_allclose([p[k - 1] for _, p in m.daily(events)], point)

    def test_common_percentile(self):
        self.assertEqual(
            dict(m.joint([[1, 1], [3, 1]], True)),
            {(0, 0): 0.5, (1, 0): 0.25, (1, 1): 0.25},
        )
        self.assertEqual(dict(m.joint([[1, 1], [3, 1]], False))[(0, 1)], 0.125)

    def test_tail_numbers_wrap(self):
        d = {"first": 99990, "last": 103110, "suffix": ["0000", "0003", "123", "75"]}
        u = np.linspace(0, 1, 501, endpoint=False)
        brute = [
            sum(str(n).endswith(tuple(d["suffix"])) for n in range(start, start + 1000))
            for start in np.floor(u * 2122).astype(int) + 99990
        ]
        np.testing.assert_array_equal(a.count(d, u), brute)

    def test_overlapping_suffix(self):
        with self.assertRaises(AssertionError):
            a.validate(
                dict(first=1, last=10000, suffix=["0", "10"], wins=1100),
                dict(units=10000, wins=1100),
            )

    def test_archive(self):
        data = json.loads((m.HERE / "results.json").read_text())
        checks = json.loads((m.HERE / "audit.json").read_text())
        self.assertEqual(len(m.load()), 359)
        for name, v in data.items():
            self.assertEqual(len(v["series"]), 264)
            for j, r in enumerate(v["summary"]):
                self.assertAlmostEqual(
                    r["risk"], sum(d["first"][j] for d in v["series"])
                )
                self.assertGreater(r["old"] + r["new"], j + 1)
                self.assertLessEqual(r["highest"], r["risk"])
                if j:
                    self.assertLess(r["risk"], v["summary"][j - 1]["risk"])
            a.check(checks[name]["risk"], v["summary"], a.N)
        for c in checks.values():
            self.assertEqual(sum(c["frequency"]), a.N)
            self.assertEqual(
                [sum(c["frequency"][k + 1 :]) / a.N for k in m.LIMITS], c["risk"]
            )
        a.check(checks["random"]["risk"], data["base"]["summary"], a.N)

    def test_render(self):
        from render357 import render

        for f, content in zip(("RESULTS.md", "viewer.html"), render()):
            self.assertEqual((m.HERE / f).read_text(), content)
            self.assertNotIn("__DATA__", content)


if __name__ == "__main__":
    unittest.main()
