"""Register the four fixed allocation drift trials once each."""

import hashlib
import json
import sys

from run249 import DATA, HERE, RULES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [DATA / (k + ".json.gz") for k in ["calendar", "SPY", "IEF", "cash"]]
    files += [
        HERE / k
        for k in [
            "PLAN.md",
            "CALENDAR.md",
            "ATTRIBUTION.md",
            "spy.json",
            "dividends249.py",
            "run249.py",
            "explain249.py",
            "books.json.gz",
            "trades.csv",
            "results.json",
            "explain.json",
            "checks.json",
        ]
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("us")
            if r.get("family") == "L249-mix-rebalance"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "us",
                "hold": 2,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L249_" + k
            stats = {
                "n": r["n"],
                "net": r["net"],
                "diff_a": r["A"]["diff"],
                "diff_b": r["B"]["diff"],
                "diff_c": r["C"]["diff"],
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
                "us",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L249-mix-rebalance",
                    "motivation": "固定股债权重偏离与月末、季末再平衡需求，前后两个交易日",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-249 四条探索。均为美国 ETF，历史已用，同期股债组合、反向、提前五日三项对照。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
