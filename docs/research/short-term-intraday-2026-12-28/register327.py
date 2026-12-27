"""Register the eight L-327 exploratory rules, with fixed source hashes."""

import hashlib
import json
import sys

from fetch327 import DAILY
from fetch327 import P as HERE

# isort: split

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        HERE / f
        for f in [
            "PLAN.md",
            "fetch327.py",
            "study327.py",
            "bars.json.gz",
            "sources.json",
        ]
    ] + [DAILY]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())["tests"]
    assert set(results) == {
        p + "_" + r for p in ("IC", "IF") for r in ("T", "R", "TS", "RS")
    }
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L327-intraday"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold_minutes": 20,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L327_" + k
            stats = {
                "n": r["n"],
                "net": r["means"]["net"],
                "diff_a": r["test"]["direction"]["mean"],
                "diff_b": r["test"]["earlier"]["mean"],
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
                    "family": "L327-intraday",
                    "motivation": "股指期货早盘方向与尾盘延续或反转",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-327 八项股指期货二十分钟探索，单位基点，已用历史，非独立留出。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
