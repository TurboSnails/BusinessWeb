"""Log only the six prespecified rules. Original data and method audit included."""

import json
from hashlib import sha256

from volume245 import HERE, PREV, RULES, lib

# isort: split
from tape243 import OLD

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
            PREV / "minutes.json.gz",
            PREV / "events.csv.gz",
            PREV / "results.json",
            PREV / "tape243.py",
            PREV / "run243.py",
            PREV / "fetch243.py",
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
    family = "L245-volume-clock"
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for k in RULES:
            stats = {
                f: tests[k][f] for f in ("orders", "n_days", "mean", "holm", "watch")
            }
            name = "L245_" + k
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
                    "motivation": "检验同一半小时内放量是否配合五分钟方向与收盘位置",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-245 六项信号日成交分布探索。使用锁箱前个股旧史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
