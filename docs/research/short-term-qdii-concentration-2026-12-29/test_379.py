import json
import unittest

from study379 import HERE, accounts, episodes, exposed, peer_sample, prior, scan


def trade(i, high=True, gain=1.0, late=0):
    return {
        "date": f"{i:02}",
        "entry": f"{i + 1:02}",
        "exit": f"{i + 6 + late:02}",
        "late": late,
        "high": high,
        "warning": False,
        "status": "sold",
        "gain": gain,
        "free": gain - 0.2,
    }


class Diagnostics(unittest.TestCase):
    def test_buy_close_excluded(self):
        self.assertFalse(exposed(1, 6, 0, 1))

    def test_last_close_included(self):
        self.assertTrue(exposed(1, 6, 6, 7))

    def test_late(self):
        self.assertTrue(exposed(1, 8, 7, 7))
        self.assertFalse(exposed(1, 6, 7, 7))

    def test_episodes(self):
        x = episodes(
            [trade(i, i in [0, 5, 11], 4 if i == 11 else 1) for i in range(12)]
        )
        self.assertEqual(x["longest"]["n"], 2)
        self.assertEqual(x["average"], 2.5)

    def test_peer(self):
        d = {i: [trade(0, gain=i), trade(1, late=int(i == 2))] for i in range(4)}
        self.assertAlmostEqual(peer_sample(d, 3)["relative"], 2)
        self.assertEqual(peer_sample(d, 3)["n"], 1)

    def test_no_refill(self):
        rows = [trade(i, late=int(i == 0)) for i in range(13)]
        x = accounts(rows, [True] + [False] * 12)
        self.assertEqual(x[0]["n"], 2)
        self.assertAlmostEqual(x[0]["base"], -1)
        self.assertEqual(x[0]["rule"], 0)

    def test_edges(self):
        rows = [trade(i, i % 2 == 0) for i in range(40)]
        rows[0] = {
            "date": "00",
            "entry": "01",
            "high": True,
            "status": "cash",
            "gain": 0,
            "free": 0,
            "warning": False,
        }
        curve = scan(rows, [f"{j:02}" for j in range(46)], 20)["curve"]
        self.assertEqual(len(curve), 25)
        self.assertEqual(curve[0]["n"], 10)
        self.assertEqual(curve[-1]["end"], "45")

    def test_cut_tie(self):
        rows = [trade(i, i % 2 == 0) for i in range(40)]
        self.assertEqual(
            scan(rows, [f"{j:02}" for j in range(46)], 1)["minima"]["gain"]["start"],
            "02",
        )

    def test_trigger(self):
        self.assertTrue(prior.signal("159866", "", 1.03, 1)[1])
        self.assertIsNone(prior.signal("159866", "", None, 1)[1])

    def test_holm(self):
        x = json.loads((HERE / "results.json").read_text())
        raw = [v[0] for v in x["holm"].values()]
        self.assertEqual(len(raw), 10)
        for p, h in x["holm"].values():
            self.assertAlmostEqual(
                h, min(1, max(q * sum(r >= q for r in raw) for q in raw if q <= p))
            )

    def test_diagnostics(self):
        x = json.loads((HERE / "results.json").read_text())
        self.assertEqual(len(x["joint"]), 121)
        for v in x["funds"].values():
            self.assertEqual(
                sum(t["n"] for t in v["episodes"]["rows"]), v["test"]["high"]["n"]
            )
            self.assertEqual(len(v["stress"]["20"]["curve"]), 1067)
            self.assertEqual(
                v["newWatch"],
                v["test"].get("watch") is None and v["legacyCriteria"] and v["robust"],
            )


if __name__ == "__main__":
    unittest.main()
