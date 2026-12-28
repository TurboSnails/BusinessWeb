"""Register the eight L-338 exploratory rules, with fixed source hashes."""

import hashlib
import json
import sys

from intraday338 import CLOCK, HERE, RULES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        HERE / n for n in ["PLAN.md", "SAMPLE.md", "intraday338.py", "quotes.json.gz"]
    ] + [CLOCK / n for n in ["clock265.py", "panel.csv.gz", "ledger.csv.gz"]]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L338-cash-intraday"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 0,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L338_" + k
            stats = {
                "n": r["checks"]["base"]["days"],
                "net": r["checks"]["base"]["gain"],
                "bp": r["checks"]["base"]["bp"],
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
                    "family": "L338-cash-intraday",
                    "motivation": "货币 ETF 上午买入、下午卖出能否覆盖回购延迟和交易成本",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-338 八项货币 ETF 日内探索，net 为全期相对 GC001 的总增量（元），非独立验证。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
