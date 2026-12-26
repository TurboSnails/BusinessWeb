"""Log only the six prespecified rules. Original data and method audit included."""

import json
from hashlib import sha256

from fetch238 import HERE
from run238 import PREV, RULES, base, lib

PRIOR = lib.PRIOR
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
            HERE.parent / "short-term-forced-2026-12-26" / "replay233.py",
            PREV / "stake215.py",
            PRIOR / "l185.py",
            base.BASE / "l171.py",
            base.EARLIER / "scan.py",
            base.EARLIER / "account.py",
            base.OLD / "engine.py",
            base.VOL / "l173.py",
        ]
    )
    source = sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    ledger = guard.TrialLedger()
    family = "L238-north-stock"
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for k in RULES:
            stats = {f: tests[k][f] for f in ("n", "dates", "net", "holm", "watch")}
            name = "L238_" + k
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
                    "motivation": "沪深股通成交前十的关注延续及阴缩阳放",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-238 六项榜单探索，买卖方向仅用于事后核查。使用锁箱前个股旧史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
