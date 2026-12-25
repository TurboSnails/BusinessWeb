"""Register each intraday rule once as an exploratory trial."""

import hashlib
import sys

from data204 import HERE, PREV, STATS, data203, read
from trade204 import NAMES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [data203.DAILY, PREV / "data203.py", STATS / "stats200.py"] + [
        HERE / n
        for n in [
            "PLAN.md",
            "CHECKS.md",
            "data204.py",
            "trade204.py",
            "stats204.py",
            "checks204.py",
            "verify204.py",
            "signals.csv.gz",
            "audit.json",
            "tape.npz",
            "events.csv.gz",
            "orders.json.gz",
            "accounts.json.gz",
            "results.json",
            "checks.json",
        ]
    ]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = read(HERE / "results.json")
    assert list(results) == NAMES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L204-absorption"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 1,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L204_" + k
            stats = {
                "n": r["n"],
                "net": r["avg"]["net"],
                "diff_a": r["A"]["diff"],
                "diff_b": r["B"]["diff"],
                "holm": r["holm"],
                "watch": r["watch"],
            }
            if name in prior:
                assert (
                    prior[name]["source_hash"] == source
                    and prior[name]["stats"] == stats
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L204-absorption",
                    "motivation": "宽基ETF放量下跌日的分钟冲击方向与次日回报",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-204 八项分钟探索，历史时段已经使用，未动个股锁箱。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
