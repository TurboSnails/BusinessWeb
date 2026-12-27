"""Register the six cash-backed index option trials once each."""

import hashlib
import json
import sys

from extract285 import ARCHIVE, CAL, HERE
from run285 import RULES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        ARCHIVE / "sources.json",
        ARCHIVE / "fetch229.py",
        CAL,
    ]
    files += [
        HERE / k
        for k in [
            "PLAN.md",
            "CHECK.md",
            "extract285.py",
            "chains.json.gz",
            "run285.py",
            "trades.json.gz",
            "results.json",
            "nav.json.gz",
            "daily285.py",
            "daily.json.gz",
            "cross.json",
            "audit285.py",
            "audit.json.gz",
            "checks.json",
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
            if r.get("family") == "L285-index-putwrite"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5 if k.endswith("W") else 1,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L285_" + k
            stats = {
                "n": r["n"],
                "net": r["mean"][0],
                "diff_a": r["mean"][1],
                "diff_b": r["mean"][2],
                "holm": r["holm"],
                "watch": r["observe"],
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
                    "family": "L285-index-putwrite",
                    "motivation": "中金所现金担保卖出近月平值看跌期权，到期周或到期日开盘至交割",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-285 六项探索。三个股指期权，按全额现金担保，A 与 B 采用昨 Delta 和半份期货毛收益。已用历史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
