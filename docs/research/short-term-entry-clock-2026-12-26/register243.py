"""Log only the nine prespecified rules. Original data and method audit included."""

import json
from hashlib import sha256

from tape243 import HERE, OLD, RULES, lib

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
            OLD / "slots.csv",
            OLD / "orders242.py",
            OLD / "book242.py",
            lib.HERE / "l171.py",
            base.EARLIER / "scan.py",
            base.EARLIER / "account.py",
            base.OLD / "engine.py",
        ]
    )
    source = sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    ledger = guard.TrialLedger()
    family = "L243-minute-entry"
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for k in RULES:
            stats = {
                f: tests[k][f] for f in ("orders", "n_days", "mean", "holm", "watch")
            }
            name = "L243_" + k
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
                    "motivation": "财报及解禁订单延后执行与首五分钟方向",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-243 九项开盘后执行探索，日线核对只作审计。使用锁箱前个股旧史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
