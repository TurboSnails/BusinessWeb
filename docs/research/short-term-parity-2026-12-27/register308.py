"""Register the twelve index parity trials once each."""

import hashlib
import json
import sys

from source308 import ROOT as HERE
from source308 import SRC
from study308 import RULES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [SRC / "chains.json.gz", SRC / "extract285.py", SRC / "run285.py"]
    files += [
        HERE / k
        for k in [
            "PLAN.md",
            "CHECK.md",
            "source308.py",
            "study308.py",
            "audit308.py",
            "daily.json.gz",
            "events.json.gz",
            "results.json",
            "audit.json",
            "bounds.json.gz",
        ]
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L308-index-parity"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5 if k[2] == "W" else 1,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L308_" + k
            stats = {
                "n": r["months"],
                "net_yuan": r["mean"],
                "complete": r["full"],
                "partial": r["partial"],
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
                    "family": "L308-index-parity",
                    "motivation": "中金所同月同执行价股指看涨看跌和期货的价差向交割收敛",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-308 十二项探索。每月净均单位为元，A 以开盘模拟，B 逐腿限价，含未成交月。已用历史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
