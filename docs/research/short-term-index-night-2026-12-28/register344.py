"""Register the four L-344 exploratory rules, with fixed source hashes."""

import hashlib
import json
import sys

from audit344 import HOURS
from fetch344 import A
from fetch344 import P as HERE
from study278 import ACT, FUNDS, FUT

# isort: split

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        HERE / f
        for f in [
            "PLAN.md",
            "fetch344.py",
            "study344.py",
            "bars.json.gz",
            "sources.json",
            "audit344.py",
            "extra.json.gz",
            "UNITS.md",
            "CHECK.md",
        ]
    ] + [
        ACT,
        FUT,
        FUNDS,
        HOURS,
        A / "short-term-basis-carry-2026-12-27/market.json.gz",
        A / "short-term-basis-carry-2026-12-27/study278.py",
        A / "short-term-basis-carry-2026-12-27/fetch278.py",
    ]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    assert set(results) == {"IH", "IF", "IC", "IM"}
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L344-index-night"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold_nights": 1,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L344_" + k
            stats = {
                "n": r["n"],
                "net": r["test"]["net"]["mean"],
                "absReduction": r["test"]["reduction"]["mean"],
                "blocked": r["blocks"],
                "holm": r["holm"],
                "watch": r["watch"],
            }
            if name in prior:
                assert (
                    prior[name]["source_hash"] == source
                    and prior[name]["stats"] == stats
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L344-index-night",
                    "motivation": "宽基计划买单期指过夜的成本与风险",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-344 四项执行探索，订单相对收盘少付金额，单位基点，已用历史，非独立留出。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
