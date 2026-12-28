"""Record the single planned trial in the append-only CN exploration ledger."""

import hashlib
import sys

from budget355 import BASE, HERE, read

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def main():
    r = read(HERE / "results.json")
    files = [
        HERE / p
        for p in (
            "PLAN.md",
            "amount355.py",
            "budget355.py",
            "audit355.py",
            "amounts.csv",
            "blocks.json",
            "issues.csv",
            "results.json",
            "audit.json",
        )
    ]
    files += [
        BASE / p
        for p in (
            "lottery354.py",
            "audit354.py",
            "proof.json",
            "offers.json.gz",
            "issues.csv",
            "draws.json.gz",
        )
    ]
    files.append(HERE.parent / "short-term-cb-supply-2026-12-25/supply.json.gz")
    source = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    name = "L355_B"
    params = {
        "rule": "B",
        "units": 100,
        "min_face": 1000000000,
        "time": 1,
        "cost": 0.0015,
        "carry": 0.02,
    }
    cfg = {
        "market": "cn",
        "exit": "first open",
        "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
    }
    stats = r["100"]
    ledger = guard.TrialLedger()
    with ledger.locked():
        old = [v for v in ledger.read("cn") if v.get("factor") == name]
        if old:
            assert (
                len(old) == 1
                and old[0]["source_hash"] == source
                and old[0]["stats"] == stats
            )
            return
        h = guard.stable_hash
        ledger.append(
            "cn",
            {
                "event": "evaluate",
                "mode": "explore",
                "factor": name,
                "family": "L355-cb-budget",
                "motivation": "逐只申购十万元，仅选发行至少十亿元的转债，T+2 缴款，上市首日开盘卖出",
                "source_hash": source,
                "params": params,
                "params_hash": h(params, 64),
                "config": cfg,
                "config_hash": h(cfg, 64),
                "trial_id": name + "-" + h([params, cfg]),
                "stats": stats,
                "note": "L-355 一项探索，净额为含未中签的人民币期望值。无独立验证。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    main()
