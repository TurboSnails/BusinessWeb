"""Pack changed orders and paired, zero-centred priority histograms for offline use."""

import json
from pathlib import Path

import numpy as np
import pandas as pd

root = Path(__file__).resolve().parent
df = pd.read_csv(root / "changes.csv.gz", dtype={"code": str})
paths = pd.read_csv(root / "paths.csv.gz")
bars = {}
for key in ("BA", "CB", "CA"):
    # Put ties in a separate central bar. Other bars are 2,000 yuan wide.
    values = paths[key].to_numpy()
    idx = np.sign(values) * np.ceil(np.abs(values) / 2000)
    bars[key] = [int((idx == n).sum()) for n in range(-45, 46)]
    assert sum(bars[key]) == len(paths)
data = {
    "stats": json.loads((root / "results.json").read_text()),
    "paths": json.loads((root / "priority.json").read_text()),
    "changes": json.loads(df.to_json(orient="records")),
    "bars": bars,
}
(root / "viewer.html").write_text(
    (root / "viewer.template")
    .read_text()
    .replace("/*DATA*/", json.dumps(data, separators=(",", ":")))
)
