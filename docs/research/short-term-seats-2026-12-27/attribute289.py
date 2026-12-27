"""Decompose the existing hit vs. peer differences without rematching."""

import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent


def describe(events, pairs, rule, original):
    eligible = events[events["base" + rule[1:]]]
    hit = eligible[eligible[rule]]
    other = eligible[~eligible[rule]]
    sample = pairs[(pairs.rule == rule) & (pairs["mode"] == "main")]
    selected = events.iloc[sample.row.to_numpy()]
    peers = events.iloc[sample[list("abcde")].to_numpy().ravel()]
    assert selected[rule].all() and not peers[rule].any()
    assert len(selected) == original["main"]["n"]
    rates = peers.sign.map(other.groupby("sign").inst.mean())
    assert rates.notna().all()
    a, b, c, d, e = (
        hit.inst.mean(),
        selected.inst.mean(),
        peers.inst.mean(),
        rates.mean(),
        other.inst.mean(),
    )
    np.testing.assert_allclose(
        [a, e, b, c, b - c],
        [
            original["raw"][1]["inst"],
            original["raw"][0]["inst"],
            *[original["main"]["inst"][key] for key in ("hit", "control", "delta")],
        ],
        rtol=0,
        atol=1e-12,
    )
    parts = {
        "selection": a - b,
        "matched": b - c,
        "within_sign": c - d,
        "sign_mix": d - e,
    }
    np.testing.assert_allclose(sum(parts.values()), a - e, rtol=0, atol=1e-12)
    return {
        "raw_gap": a - e,
        "components": parts,
        "reweighted": d,
        "up_share": {
            name: float(group.sign.gt(0).mean())
            for name, group in zip(
                ("hit", "matched_hit", "matched_peer", "nonhit"),
                (hit, selected, peers, other),
                strict=True,
            )
        },
        "board_buy": int(selected.board.sum()),
        "institution_sell_in_board_buy": int(selected.diverge.sum()),
        "sell_share": selected.diverge.sum() / selected.board.sum(),
    }


if __name__ == "__main__":
    events = pd.read_csv(ROOT / "events.csv.gz", dtype={"code": str})
    pairs = pd.read_csv(ROOT / "pairs.csv.gz")
    report = json.loads((ROOT / "results.json").read_text())["directions"]
    out = {rule: describe(events, pairs, rule, report[rule]) for rule in ("P0", "P2")}
    (ROOT / "attribution.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )
