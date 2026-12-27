"""Register the eight L-328 exploratory rules, with fixed source hashes."""

import hashlib
import json
import sys

from fetch328 import CAL
from fetch328 import P as HERE

# isort: split

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        HERE / f
        for f in [
            "PLAN.md",
            "CHECK.md",
            "daily.json.gz",
            "fetch328.py",
            "study328.py",
            "bars.json.gz",
            "sources.json",
        ]
    ] + [CAL, HERE.parent / "short-term-intraday-2026-12-28/study327.py"]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())["tests"]
    assert set(results) == {
        p + "_" + r for p in ("AU", "AG") for r in ("ST", "SR", "XT", "XR")
    }
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L328-metals"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold_minutes": 20,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L328_" + k
            stats = {
                "n": r["n"],
                "net": r["means"]["net"],
                "diff_a": r["test"]["direction"]["mean"],
                "diff_b": r["test"]["earlier"]["mean"],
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
                    "family": "L328-metals",
                    "motivation": "金银夜盘方向与日盘尾段的跨品种延续和反转",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-328 八项贵金属期货二十分钟探索，单位基点，已用历史，非独立留出。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
