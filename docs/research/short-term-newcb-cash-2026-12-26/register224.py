"""Register the three L-224 exploratory rules, with fixed source hashes."""

import hashlib
import json
import sys

from cash224 import CB, REPO, RULES
from cash224 import ROOT as HERE

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".json", ".gz", ".csv", ".py"}
        or p.name == "PLAN.md"
    )
    files.extend(
        [
            HERE / "TIMING.md",
            HERE / "AFTER.md",
            REPO / "rates.json.gz",
            REPO / "overnight.csv.gz",
            CB / "orders.csv.gz",
            CB / "daily.csv.gz",
        ]
    )
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())["tests"]
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L224-money-cash"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 1,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L224_" + k
            stats = {
                "n": r["base"]["n"],
                "net": r["base"]["net"] / 100,
                "bp": r["base"]["bp"],
                "holm": r["base"]["holm"],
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
                    "family": "L224-money-cash",
                    "motivation": "货币 ETF 限价成交后的分配和价差能否覆盖隔夜回购机会成本与执行摩擦",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-224 三项 511990 现金探索，net 为全期相对 GC001 的总增量（元），非独立验证。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
