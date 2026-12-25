"""One diagnostic, no additional trading rule."""

import hashlib
import sys

from fetch199 import AUDIT, HERE, read

# isort: split
from market196 import OLD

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
            "VOLUME.md",
            "OVERLAP.md",
            "fetch199.py",
            "quote199.py",
            "calibrate199.py",
            "replay199.py",
            "stats199.py",
            "overlap199.py",
            "bars.json.gz",
            "daily.json.gz",
            "units.json",
            "books.json.gz",
            "coverage.csv",
            "trades.csv",
            "results.json",
            "overlap.json",
        ]
    ]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    name = "L199_newcb_fill"
    r = read(HERE / "results.json")
    stats = {
        "n": r["60"]["samples"]["all"]["orders"],
        "paired_change": r["60"]["samples"]["all"]["diff"],
        "delayed_cagr": r["accounts"]["15"]["both"]["cagr"],
    }
    config = {
        "market": "cn",
        "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
        "hold": 10,
    }
    params = {"rule": "L195_R10_execution", "kind": "intraday_fill"}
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
                "family": "L199-newcb-fill",
                "motivation": "新券开盘分时价格和交易量核查",
                "params": params,
                "params_hash": guard.stable_hash(params, 64),
                "config": config,
                "config_hash": guard.stable_hash(config, 64),
                "trial_id": name + "-" + guard.stable_hash([params, config]),
                "source_hash": source,
                "stats": stats,
                "note": "L-199 旧史解释，不增加交易候选。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    register()
