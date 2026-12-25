"""Two exploratory trials. No unsealing, no tuning on the control dates."""

import hashlib
import sys

from align202 import CN
from data202 import CAL, HERE, PAIRS, PREV, read
from seollal202 import RATE

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    paths = [CN, PREV, CAL] + [
        HERE / n
        for n in [
            "PLAN.md",
            "DATA.md",
            "ALIGN.md",
            "data202.py",
            "seollal202.py",
            "align202.py",
            "exact202.py",
            "prices.json.gz",
            "events.json",
            "results.json",
            "alignment.json",
            "exact.json",
        ]
    ]
    sig = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    results = read(HERE / "results.json")["stats"]
    ledger = guard.TrialLedger()
    with ledger.locked():
        for k, r in results.items():
            market = k.lower()
            name = "L202_seollal_" + market
            existing = [row for row in ledger.read(market) if row.get("factor") == name]
            stats = {
                "n": r["net"]["n"],
                "net": r["net"]["mean"],
                "wins": r["net"]["wins"],
                "holm": r["holm"],
                "watch": bool(k == "KR" and r["gate"]),
            }
            if existing:
                assert (
                    len(existing) == 1
                    and existing[0]["stats"] == stats
                    and existing[0]["source_hash"] == sig
                )
                continue
            params = {"in": -4, "out": 2, "fee": RATE[k], "pair": list(PAIRS[k])}
            cfg = {
                "market": market,
                "hold": 6,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            ledger.append(
                market,
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "status": "ok",
                    "family": "L202-seollal",
                    "factor": name,
                    "motivation": "韩国春节中盘换仓"
                    if k == "KR"
                    else "春节六日美股中盘对照",
                    "source_hash": sig,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-202 公开 ETF 数据，跨市场检验，未读个股留出区。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
