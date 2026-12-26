"""Single new exploratory screen using dated tender participation."""

import json
from hashlib import sha256

from fetch237 import HERE, OLD
from run237 import base


def register():
    guard = base.guard
    ledger = guard.TrialLedger()
    files = sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".py", ".json", ".csv", ".gz"} or p.name == "PLAN.md"
    )
    files.extend(
        OLD / f
        for f in (
            "calendar.csv.gz",
            "outcomes.csv",
            "curves.csv.gz",
            "signals.csv.gz",
            "settled.csv.gz",
            "run236.py",
            "source236.py",
        )
    )
    files.extend(
        [base.OLD / "engine.py", base.ROOT / "research-py/factorlab/backtest.py"]
    )
    digest = sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    result = json.loads((HERE / "results.json").read_text())
    s = result["scenarios"]["main"]
    stats = {k: s[k] for k in ["n", "dates", "selected", "net", "on_trades", "p"]}
    stats.update(holm=s["p"], watch=result["watch"])
    name = "L237_B"
    config = {
        "market": "cn",
        "hold": 10,
        "plan": str((HERE / "PLAN.md").relative_to(base.ROOT)),
    }
    params = {
        "rule": "B",
        "kind": "screen",
        "history_min": 3,
        "residual_loss": 0.1,
        "visible_offset": -6,
    }
    with ledger.locked():
        prior = [r for r in ledger.read("cn") if r.get("factor") == name]
        if prior:
            assert (
                len(prior) == 1
                and prior[0]["source_hash"] == digest
                and prior[0]["stats"] == stats
            )
            return
        ledger.append(
            "cn",
            {
                "event": "evaluate",
                "mode": "explore",
                "factor": name,
                "family": "L237-tender-book",
                "motivation": "用上交所逐日预受和撤回记录预测到期申报拥挤程度",
                "source_hash": digest,
                "params": params,
                "params_hash": guard.stable_hash(params, 64),
                "config": config,
                "config_hash": guard.stable_hash(config, 64),
                "trial_id": name + "-" + guard.stable_hash([params, config]),
                "stats": stats,
                "note": "L-237 一项探索，沪市 13 日与全部申报对照，未打开个股留出。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    register()
