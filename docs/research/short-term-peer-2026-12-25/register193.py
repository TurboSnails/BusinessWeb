"""One entry per frozen peer cohort."""

import hashlib
import json

from peers193 import BASE, HERE, RULES

# isort: split
from scan import OLD, ROOT, guard


def register():
    paths = [
        HERE / q
        for q in [
            "PLAN.md",
            "peers193.py",
            "stats193.py",
            "attribution193.py",
            "triggers.csv.gz",
            "events.csv.gz",
            "pairs.csv.gz",
            "paths.json.gz",
        ]
    ]
    paths.extend([BASE / q for q in ["timing.csv", "replay192.py", "calendar192.py"]])
    paths.extend(
        [
            OLD / "engine.py",
            HERE.parent / "short-term-events-2026-12-25/scan.py",
            HERE.parent / "short-term-events-2026-12-25/account.py",
        ]
    )
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == "L193-peer"}
        for k in RULES:
            r = results[k]
            stats = {s: r[s] for s in ["n", "matched", "dates", "holm", "watch"]}
            stats["net"] = r["avg"]["net"]
            name = "L193_" + k
            if name in prior:
                assert prior[name]["stats"] == stats and prior[name]["source_hash"] == source
                continue
            cfg = {"market": "cn", "hold": 10, "plan": str((HERE / "PLAN.md").relative_to(ROOT))}
            params = {"rule": k}
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L193-peer",
                    "motivation": "先发定期报告后财报高开的同行，买入同申万二级待披露股票",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-193 旧史四项探索。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
