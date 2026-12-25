"""Register L-190 and verify a second run is a no-op."""

import hashlib
import json

from retest190 import BASE, HERE

# isort: split
from scan import OLD, ROOT, guard


def register():
    paths = [
        HERE / f for f in ["PLAN.md", "retest190.py", "stats190.py", "events.csv.gz", "paths.json.gz"]
    ]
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
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == "L190-retest"}
        for k, r in results.items():
            stats = {m: r[m] for m in ("n", "dates", "net", "holm", "watch")}
            name = "L190_" + k
            if name in prior:
                assert prior[name]["stats"] == stats and prior[name]["source_hash"] == source
                continue
            cfg = {"market": "cn", "hold": 5, "plan": str((HERE / "PLAN.md").relative_to(ROOT))}
            params = {"rule": k}
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L190-retest",
                    "motivation": "放量日成交均价与三日回踩",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-190 四项探索，旧史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
