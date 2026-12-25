"""One descriptive attribution of the historical CNY spread."""

import hashlib
import json

from industry194 import CAL, ETF, HERE, ROOT

# isort: split
from factorlab import guard


def register():
    paths = [CAL, ETF] + [
        HERE / name
        for name in (
            "PLAN.md",
            "industry194.py",
            "stats194.py",
            "stocks.csv.gz",
            "years.csv",
            "sectors.csv",
            "results.json",
        )
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    stats = {
        key: results[key]["neutral_six"]["mean"] for key in ("cny", "oct", "contrast")
    }
    factor = "L194_cny_industry"
    params = {"rule": "L187_six", "kind": "audit"}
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
                "family": "L194-cny",
                "motivation": "春节六日中盘相对大盘表现的行业权重与同年国庆对照",
                "source_hash": source,
                "params": params,
                "params_hash": guard.stable_hash(params, 64),
                "config": cfg,
                "config_hash": guard.stable_hash(cfg, 64),
                "trial_id": factor + "-" + guard.stable_hash([params, cfg]),
                "stats": stats,
                "note": "L-194 旧史归因，仅描述，不新增交易候选。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    register()
