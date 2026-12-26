"""Log only the four prespecified rules. Original data and method audit included."""

import json
from hashlib import sha256

from fetch240 import HERE
from run240 import PREV, RULES, base, lib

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
            HERE.parent / "short-term-cb-decisions-2026-12-25" / "fetch209.py",
            HERE.parent / "short-term-cb-decisions-2026-12-25" / "quotes209.py",
            HERE.parent / "short-term-cb-supply-2026-12-25" / "fetch197.py",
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
    family = "L240-five-percent"
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for k in RULES:
            stats = {f: tests[k][f] for f in ("n", "dates", "net", "holm", "watch")}
            name = "L240_" + k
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
                    "motivation": "股东买至举牌线的披露与交易量",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-240 四项披露探索，真实跨线日仅用于解释。使用锁箱前个股旧史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
