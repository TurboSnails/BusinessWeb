"""Register L-239 and verify a second run is a no-op."""

import hashlib
import json

from ordered239 import BLOCK, HERE, OLDER, VOL

# isort: split
from retest190 import BASE

# isort: split
from scan import OLD, ROOT, guard


def register():
    paths = sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".py", ".gz", ".json"} or p.name in ("PLAN.md", "CHECK.md")
    )
    paths.extend(
        [
            OLDER / "retest190.py",
            OLDER / "stats190.py",
            VOL / "l173.py",
            BLOCK / "l182.py",
            HERE / "replica" / "verify239.py",
            HERE / "replica" / "replica.json",
        ]
    )
    paths.extend(
        [
            BASE / "scan.py",
            BASE / "account.py",
            OLD / "engine.py",
            ROOT / "research-py/factorlab/backtest.py",
        ]
    )
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L239-ordered"
        }
        for k, r in results.items():
            stats = {m: r[m] for m in ("n", "dates", "net", "holm", "watch")}
            name = "L239_" + k
            if name in prior:
                assert (
                    prior[name]["stats"] == stats
                    and prior[name]["source_hash"] == source
                )
                continue
            cfg = {
                "market": "cn",
                "hold": 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            params = {"rule": k}
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L239-ordered",
                    "motivation": "低位反复阴缩阳放、实体中点回踩、滞涨与抗跌转强",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-239 四项探索，旧史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
