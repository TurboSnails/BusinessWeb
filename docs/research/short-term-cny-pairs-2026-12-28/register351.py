"""One descriptive attribution of the historical CNY spread."""

import hashlib
import json

from panel351 import HERE, OLD, ROOT

# isort: split
from factorlab import guard


def register():
    paths = [OLD / "stocks.csv.gz", OLD / "years.csv"] + [
        HERE / name
        for name in (
            "PLAN.md",
            "CHECK.md",
            "panel351.py",
            "stats351.py",
            "audit351.py",
            "selection351.py",
            "features.csv.gz",
            "links.csv.gz",
            "volume.csv.gz",
            "pairs.csv.gz",
            "years.csv",
            "results.json",
            "selection.json",
            "audit.json",
        )
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    stats = {
        key: results["stats"][key]["six"]["mean"] for key in ("cny", "oct", "contrast")
    }
    factor = "L351_cny_pairs"
    params = {"rule": "L194_six", "kind": "audit"}
    cfg = {"plan": str((HERE / "PLAN.md").relative_to(ROOT)), "market": "cn", "hold": 6}
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = [r for r in ledger.read("cn") if r.get("factor") == factor]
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
                "factor": factor,
                "family": "L351-cny",
                "motivation": "春节中盘的同行匹配与复市量价归因",
                "source_hash": source,
                "params": params,
                "params_hash": guard.stable_hash(params, 64),
                "config": cfg,
                "config_hash": guard.stable_hash(cfg, 64),
                "trial_id": factor + "-" + guard.stable_hash([params, cfg]),
                "stats": stats,
                "note": "L-351 旧史归因，仅描述，不新增交易候选。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    register()
