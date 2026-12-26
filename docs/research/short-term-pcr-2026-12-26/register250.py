"""Register the eight fixed index option trials once each."""

import hashlib
import json
import sys

from extract250 import ARCHIVE
from trades250 import BASE, HERE, RULES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        ARCHIVE / "sources.json",
        ARCHIVE / "fetch229.py",
        BASE / "quotes.json.gz",
        BASE / "actions.json.gz",
    ]
    files += [
        HERE / k
        for k in [
            "PLAN.md",
            "CHECK.md",
            "extract250.py",
            "counts.csv",
            "trades250.py",
            "run250.py",
            "audit250.py",
            "results.json",
            "audit.json.gz",
            "accounts.json.gz",
            "diagnostics.json",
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
            if r.get("family") == "L250-index-pcr"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 2,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L250_" + k
            stats = {
                "n": r["n"],
                "net": r["net"],
                "diff_a": r["A"]["diff"],
                "diff_b": r["B"]["diff"],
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
                    "family": "L250-index-pcr",
                    "motivation": "中金所股指期权看跌看涨成交比和持仓比组合，次日买入 ETF 持有两日",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-250 八条探索。IO 和 HO 各四组，对照分别改变持仓与成交条件，已用 ETF 历史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
