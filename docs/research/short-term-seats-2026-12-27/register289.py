"""Idempotent registration. Four trading tests plus two diagnostics."""

import json

from seats289 import ROOT, base, digest


def register():
    result = json.loads((ROOT / "results.json").read_text())
    sha = digest()
    assert result["hash"] == sha
    rows = {**result["results"], **result["directions"]}
    assert len(rows) == 6
    ledger = base.guard.TrialLedger()
    with ledger.locked():
        old = {
            x["factor"]: x for x in ledger.read("cn") if x.get("family") == "L289-seats"
        }
        for k, stats in rows.items():
            factor = "L289_" + k
            if factor in old:
                assert (
                    old[factor]["stats"] == stats and old[factor]["source_hash"] == sha
                )
                continue
            trade = k in result["results"]
            params = {"rule": k, "which": "screen" if trade else "direction"}
            cfg = {
                "plan": str((ROOT / "PLAN.md").relative_to(base.ROOT)),
                "hold": 10 if trade else None,
                "market": "cn",
            }
            h = base.guard.stable_hash
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": factor,
                    "family": "L289-seats",
                    "motivation": "单日龙虎榜与机构净额方向、阴缩阳放和后续收益",
                    "source_hash": sha,
                    "params": params,
                    "params_hash": h(params, 64),
                    "config": cfg,
                    "config_hash": h(cfg, 64),
                    "trial_id": factor + "-" + h([params, cfg]),
                    "stats": stats,
                    "note": "L-289 旧史四项探索，P0、P2 只核对机构方向。",
                },
                _locked=True,
            )
    print("verified", len(rows))


if __name__ == "__main__":
    register()
