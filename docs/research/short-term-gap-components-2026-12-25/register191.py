"""One diagnostic record. No confirmatory candidate."""

import hashlib
import json

from components191 import HERE, OLD

# isort: split
from scan import ROOT, guard


def register():
    paths = [
        HERE / q
        for q in [
            "PLAN.md",
            "components191.py",
            "stats191.py",
            "notices191.py",
            "reports.csv",
            "notices.json.gz",
            "pairs.csv.gz",
            "timing.csv",
            "days.json",
        ]
    ]
    paths.extend(
        [OLD / q for q in ["events.csv", "orders.csv", "audit183.py", "notices183.py", "match183.py"]]
    )
    paths.extend(
        [
            HERE.parent / "short-term-events-2026-12-25/scan.py",
            HERE.parent / "short-term-theme-2026-12-23/engine.py",
        ]
    )

    # DictWriter uses CRLF. Restore that representation after Git's LF normalization.
    def payload(p):
        return p.read_text().replace("\n", "\r\n").encode() if p.name == "timing.csv" else p.read_bytes()

    source = hashlib.sha256(b"".join(payload(p) for p in paths)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    stats = {
        k: {"n": v["n"], "days": v["days"], "net": v["avgs"]["net0"]}
        for k, v in results.items()
        if k in ["B", "S", "B_dated", "S_dated"]
    }
    factor = "L191_gap_components"
    params = {"rule": "L183_strict", "kind": "audit"}
    cfg = {"plan": str((HERE / "PLAN.md").relative_to(ROOT)), "market": "cn", "hold": 10}
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = [r for r in ledger.read("cn") if r.get("factor") == factor]
        if prior:
            assert len(prior) == 1 and prior[0]["stats"] == stats and prior[0]["source_hash"] == source
            return
        ledger.append(
            "cn",
            {
                "event": "evaluate",
                "mode": "explore",
                "factor": factor,
                "family": "L191-gap",
                "motivation": "原财报跳空信号与同日财报高开未入选股和普通高开股的三方比较",
                "source_hash": source,
                "params": params,
                "params_hash": guard.stable_hash(params, 64),
                "config": cfg,
                "config_hash": guard.stable_hash(cfg, 64),
                "trial_id": factor + "-" + guard.stable_hash([params, cfg]),
                "stats": stats,
                "note": "L-191 旧史事后归因，不新增候选。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    register()
