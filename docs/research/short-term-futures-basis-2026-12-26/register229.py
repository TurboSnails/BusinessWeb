"""Register the four L-229 exploratory rules, with fixed source hashes."""

import hashlib
import json
import sys

from spread229 import HERE, PRIOR

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".json", ".gz", ".csv", ".py"}
        or p.name in {"PLAN.md", "CHECK.md"}
    )
    files.append(HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz")
    files.extend(
        [
            PRIOR / "windows222.py",
            PRIOR / "sources222.py",
            PRIOR / "inputs.json",
            HERE.parent / "short-term-expiry-2026-12-25/expiry_l169.py",
            HERE.parent / "short-term-expiry-2026-12-25/cffex.csv",
        ]
    )
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())["tests"]
    assert list(results) == ["IF_weak", "IF_strong", "IC_weak", "IC_strong"]
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L229-futures-spread"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L229_" + k
            stats = {
                "n": r["n"],
                "net": r["net"],
                "diff_a": r["A"],
                "diff_b": r["B"],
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
                    "family": "L229-futures-spread",
                    "motivation": "同对股指期货次月对近月比价的极端变化能否预测宽基 ETF 五日收益",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-229 四项宽基 ETF 探索，已用历史，非独立留出。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
