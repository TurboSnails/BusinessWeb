"""Log only the five prespecified rules. Original data and method audit included."""

from hashlib import sha256

from run236 import PREV, RULES, base, lib
from source236 import HERE, read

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
    tests = read(HERE / "results.json")["tests"]
    ledger = guard.TrialLedger()
    family = "L236-tender"
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for k in RULES:
            stats = {f: tests[k][f] for f in ("n", "dates", "net", "holm", "watch")}
            name = "L236_" + k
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
                    "motivation": "要约收购公告、按比例申报和余股风险",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-236 五项要约探索，申报比例仅用于结算。使用锁箱前个股旧史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
