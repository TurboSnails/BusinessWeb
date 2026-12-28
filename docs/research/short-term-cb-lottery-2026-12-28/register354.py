"""Record the single planned trial in the append-only CN exploration ledger."""

import hashlib
import sys

from lottery354 import HERE, SALE, read, sale

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def main():
    r = read(HERE / "results.json")
    files = [
        *sale.FILES.values(),
        SALE / "sale314.py",
        SALE / "notices.json.gz",
        *[
            HERE / f
            for f in [
                "PLAN.md",
                "titles.json.gz",
                "numbers.json.gz",
                "draws.json.gz",
                "lottery354.py",
                "parse354.py",
                "audit354.py",
                "issues.csv",
                "blocks.json.gz",
                "results.json",
                "audit.json",
                "proof.json",
            ]
        ],
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    name = "L354_R"
    params = {"rule": "R", "units": 1000, "cost": 0.0015, "carry": 0.02}
    cfg = {
        "market": "cn",
        "exit": "first open",
        "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
    }
    stats = {
        **r["stats"],
        **{k: r["simulation"]["all"][k] for k in ("n", "net", "mean", "hands")},
        "watch": r["watch"],
    }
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
                "family": "L354-cb-lottery",
                "motivation": "单一账户信用申购可转债，T+2 缴款，上市首日开盘卖出",
                "source_hash": source,
                "params": params,
                "params_hash": h(params, 64),
                "config": cfg,
                "config_hash": h(cfg, 64),
                "trial_id": name + "-" + h([params, cfg]),
                "stats": stats,
                "note": "L-354 一项探索，净额为含未中签的人民币期望值。无独立验证。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    main()
