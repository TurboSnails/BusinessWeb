"""Log only the three prespecified rules. Original data and method audit included."""

import json
from hashlib import sha256

from orders242 import COUNT, GAP, HERE, RULES, UNLOCK, cal, lib

base = lib
H = lib.H

guard = base.guard


def register():
    paths = sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".gz", ".json", ".csv", ".py"}
        or p.name in ("PLAN.md", "CHECK.md")
    )
    paths.extend(
        [
            COUNT / "counts.csv.gz",
            GAP / "roster.csv",
            GAP / "timing.csv",
            GAP / "accounts.json.gz",
            GAP / "results.json",
            GAP / "calendar192.py",
            cal.GAP / "events.csv",
            UNLOCK / "l171.py",
            UNLOCK / "results.json",
            base.EARLIER / "scan.py",
            base.EARLIER / "account.py",
            base.OLD / "engine.py",
        ]
    )
    source = sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    tests = json.loads((HERE / "results.json").read_text())["books"]
    ledger = guard.TrialLedger()
    family = "L242-quarterly-veto"
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for k in RULES:
            stats = {
                f: tests[k][f] for f in ("orders", "n_days", "mean", "holm", "watch")
            }
            name = "L242_" + k
            cfg = {
                "market": "cn",
                "hold": H,
                "plan": str((HERE / "PLAN.md").relative_to(base.ROOT)),
            }
            params = {"rule": k, "kind": "screen"}
            if name in prior:
                assert (
                    prior[name]["stats"] == stats
                    and prior[name]["source_hash"] == source
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": family,
                    "motivation": "季度股东户数增加与原始订单风险",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-242 三项账户过滤探索，事后风险分解不用作交易。使用锁箱前个股旧史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
