"""Post-result audit. Keep original links intact and flag known bridge exceptions."""

import json

import numpy as np
import pandas as pd
from hold263 import HERE, rank_only, source


def main():
    def read(name):
        return pd.read_csv(
            HERE / (name + ".csv.gz"),
            parse_dates=["day"],
            dtype={"code": str, "venue": str},
            float_precision="round_trip",
        )

    z, p, b = map(read, ["eligible", "pairs", "bridge"])
    # Get trading day numbers from L-162 row ids present on each date.
    mapping = z.groupby("day").t.first()
    bad = b[b.ok_delta.eq(False)]
    assert bad.day.isin(mapping.index).all()
    unsafe = np.zeros(len(z), bool)
    for row in bad.itertuples():
        t = mapping[row.day]
        unsafe |= (z.code.eq(row.code) & z.t.between(t - 5, t + 9)).to_numpy()
    keep = ~unsafe[p[["row_id", "c1", "c2", "c3", "c4", "c5"]].to_numpy()].any(axis=1)
    keys = ["code", "year", "candle", "change"]
    broad = z[~z.hit].groupby(keys).up.mean()
    any_peer = p.join(broad.rename("broad"), on=keys, validate="many_to_one")
    assert any_peer.broad.notna().all()
    board = rank_only(source())[["day", "venue"]].drop_duplicates().assign(valid=1)
    x = p.merge(board, on=["day", "venue"], how="left", validate="many_to_one")
    output = {
        "without_errors": {
            "n": int(keep.sum()),
            "differences": p.loc[
                keep, ["diff_up", "diff_later", "diff_share", "diff_net"]
            ]
            .mean()
            .to_dict(),
        },
        "same_hits": {
            "up": p.up.mean(),
            "broad_control": any_peer.broad.mean(),
            "strict_control": p.ctrl_up.mean(),
        },
        "no_board": int(x.valid.isna().sum()),
        "ranked": int((x.valid.notna() & ~x.off).sum()),
    }
    (HERE / "audit.json").write_text(
        json.dumps(output, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
