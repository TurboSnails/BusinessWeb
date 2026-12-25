"""One diagnostic, no additional trading rule."""

import hashlib
import sys

from path198 import AUDIT, HERE, OLD, read

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        AUDIT / q
        for q in ["book.json.gz", "trades.json.gz", "account196.py", "market196.py"]
    ]
    files += [
        OLD / (pre + n)
        for pre in ["", "later_"]
        for n in ["calendar.json", "quotes.json.gz"]
    ]
    files += [
        HERE / q
        for q in [
            "PLAN.md",
            "GAPS.md",
            "path198.py",
            "measure198.py",
            "flows.json.gz",
            "delayed.json.gz",
            "results.json",
            "contributions.csv",
        ]
    ]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    name = "L198_newcb_timing"
    r = read(HERE / "results.json")
    stats = {
        "n": r["all"]["n"],
        "intraday": r["all"]["avg"]["edge_intraday"],
        "overnight": r["all"]["avg"]["edge_overnight"],
        "delayed_cagr": r["accounts"]["15"]["late"]["cagr"],
    }
    config = {
        "market": "cn",
        "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
        "hold": 10,
    }
    params = {"rule": "L195_R10_execution", "kind": "timing"}
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = [v for v in ledger.read("cn") if v.get("factor") == name]
        if prior:
            assert (
                len(prior) == 1
                and prior[0]["stats"] == stats
                and prior[0]["source_hash"] == source
            )
            return
        ledger.append(
            "cn",
            {
                "event": "evaluate",
                "mode": "explore",
                "factor": name,
                "family": "L198-newcb-timing",
                "motivation": "开盘买入新券十日路径与延误归因",
                "params": params,
                "params_hash": guard.stable_hash(params, 64),
                "config": config,
                "config_hash": guard.stable_hash(config, 64),
                "trial_id": name + "-" + guard.stable_hash([params, config]),
                "source_hash": source,
                "stats": stats,
                "note": "L-198 旧史解释，不增加交易候选。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    register()
