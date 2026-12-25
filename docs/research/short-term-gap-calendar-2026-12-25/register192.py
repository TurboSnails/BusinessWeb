"""Register the one exploration. Income values play no role in selection."""

import hashlib

from calendar192 import GAP, HERE, SECOND, json

# isort: split
from scan import ROOT, guard


def register():
    paths = [
        HERE / q
        for q in [
            "PLAN.md",
            "calendar192.py",
            "notices192.py",
            "replay192.py",
            "attribution192.py",
            "reports.csv",
            "notices.json.gz",
            "roster.csv",
            "timing.csv",
            "events.csv",
            "pairs.csv.gz",
            "accounts.json.gz",
        ]
    ]
    paths.extend(
        [
            GAP / q
            for q in ["events.csv", "audit183.py", "match183.py", "notices183.py", "notices.json.gz"]
        ]
    )
    paths.extend(
        [
            SECOND / "notices.json.gz",
            HERE.parent / "short-term-events-2026-12-25/scan.py",
            HERE.parent / "short-term-events-2026-12-25/account.py",
            HERE.parent / "short-term-theme-2026-12-23/engine.py",
        ]
    )
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    stats = {k: results[k] for k in ["n", "dates", "watch"]}
    stats.update(
        net=results["all"]["net0"],
        edge=results["matched"]["edge"],
        new=results["new"]["edge"],
        cagr=results["accounts"]["main"]["cagr"],
    )
    factor = "L192_calendar_gap"
    params = {"rule": "timed_report_calendar", "kind": "screen"}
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
                "family": "L192-calendar",
                "motivation": "定期报告公告时间与高开后的收益，独立于归母利润字段",
                "source_hash": source,
                "params": params,
                "params_hash": guard.stable_hash(params, 64),
                "config": cfg,
                "config_hash": guard.stable_hash(cfg, 64),
                "trial_id": factor + "-" + guard.stable_hash([params, cfg]),
                "stats": stats,
                "note": "L-192 旧史，1 项探索，未使用独立样本。",
            },
            _locked=True,
        )


if __name__ == "__main__":
    register()
