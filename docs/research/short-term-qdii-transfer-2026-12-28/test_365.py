import unittest

from transfer365 import FUNDS, HERE, OLD, base, market, phases, read, section, split


class Tests(unittest.TestCase):
    def test_nav_day(self):
        self.assertEqual(split("159941", "2022-07-01", "2022-07-04", True), 4)
        self.assertEqual(split("159941", "2022-07-01", "2022-07-04"), 1)

    def test_price_day(self):
        self.assertEqual(split("159941", "2022-07-04", "2022-07-05"), 4)
        self.assertEqual(split("159941", "2022-07-04", "2022-07-05", True), 1)
        self.assertEqual(split("513030", "2022-07-04", "2022-07-05"), 1)

    def test_no_group(self):
        self.assertIsNone(section([{"warning": False}])["diff"])

    def test_nontrading_date(self):
        self.assertEqual(
            base.signals([1, 4], [(2, "溢价", "id"), (4, "溢价", "id2")]),
            {1: ["id", "id2"]},
        )

    def test_entry_at_limit(self):
        r = read(OLD, "prices") | read(HERE, "prices")
        d = ["2022-07-04", "2022-07-05"]
        m = market(d, r)
        self.assertEqual(m.limits["159941"][1], (536, 656))
        self.assertTrue(base.can(m, "159941", 1, "buy"))
        m.p["159941"][1] = (None, 656)
        self.assertFalse(base.can(m, "159941", 1, "buy"))

    def test_mirror(self):
        r = read(OLD, "prices") | read(HERE, "prices")
        q = read(OLD, "mirror") | read(HERE, "mirror")
        d = [a[0] for a in r["510300"]["rows"] if a[0] >= "2022-05-31"]
        m = market(d, r)
        self.assertEqual(m.p, market(d, r, q).p)
        self.assertEqual(set(m.p), set(FUNDS))

    def test_phases(self):
        a = [
            {
                "date": f"{i:02d}",
                "exit": f"{i + 6:02d}",
                "status": "sold",
                "warning": i == 0,
                "gain": 10,
            }
            for i in range(12)
        ]
        s = phases(a)
        self.assertEqual(len(s), 6)
        self.assertAlmostEqual(s[0]["delta"], 9)
        self.assertEqual(s[1]["removed"], 0)
        a[0]["exit"] = "07"
        self.assertEqual(phases(a)[0]["n"], 1)
        a[0]["status"] = "cash"
        self.assertEqual(phases(a)[0]["removed"], 0)

    def test_marked(self):
        a = [
            {
                "date": f"{i:02d}",
                "exit": "10",
                "status": "marked",
                "warning": True,
                "gain": 5,
            }
            for i in range(6)
        ]
        self.assertTrue(all(r["marked"] for r in phases(a)))


if __name__ == "__main__":
    unittest.main()
