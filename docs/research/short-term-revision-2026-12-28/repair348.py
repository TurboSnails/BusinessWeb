"""Disclosure-level transcription errata. No returns, account or earnings-file inputs."""

import gzip
import json

from classify348 import HERE, classify

COLUMNS = {
    "1205817487": (-32087.88, -24957.24),
    "1201293226": (-14660.26, -9162.63),
    "1208030947": (-340.58, -97.31),
    "1205155680": (-15865.0, 10576.0),
    "1205153405": (-1000.0, 1000.0),
}
OLD_LOSS = {"1207688179", "1205546144", "1201955172", "1201683957", "1200590166"}
NEW_LOSS = {"1207252998", "1212685024"}


def correct(r):
    k = r["id"]
    if k not in COLUMNS and k not in OLD_LOSS and k not in NEW_LOSS:
        return r
    old = r["oldLow"], r["oldHigh"]
    new = r["newLow"], r["newHigh"]
    if k in COLUMNS:
        new = COLUMNS[k]
    if k in OLD_LOSS:
        assert min(old) > 0
        old = -old[1], -old[0]
    if k in NEW_LOSS:
        assert min(new) > 0
        new = -new[1], -new[0]
    v = classify(old, new, r["columns"])
    if new[0] < 0 < new[1]:
        v["kind"] = "crossZero"
    return r | v


def build():
    data = json.loads(gzip.decompress((HERE / "classified.json.gz").read_bytes()))
    fixed = list(map(correct, data))
    edits = []
    for a, b in zip(data, fixed, strict=True):
        if a == b:
            continue
        edits.append(
            {
                "id": a["id"],
                "code": a["code"],
                "path": a["path"],
                "reason": "columns" if a["id"] in COLUMNS else "loss",
                "before": [
                    a[f] for f in ["oldLow", "oldHigh", "newLow", "newHigh", "kind"]
                ],
                "after": [
                    b[f] for f in ["oldLow", "oldHigh", "newLow", "newHigh", "kind"]
                ],
            }
        )
    assert len(edits) == 12
    (HERE / "corrected.json.gz").write_bytes(
        gzip.compress(
            json.dumps(fixed, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )
    (HERE / "changes.json").write_text(json.dumps(edits, indent=2) + "\n")


if __name__ == "__main__":
    build()
