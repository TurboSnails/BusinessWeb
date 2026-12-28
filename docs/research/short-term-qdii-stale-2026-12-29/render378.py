import json

from study378 import FUNDS, HERE

data = json.loads((HERE / "results.json").read_text())
timing = json.loads((HERE / "timing.json").read_text())
for i, (c, name) in enumerate(FUNDS.items()):
    data[c].update(index=i, name=name, timing=timing[c])
template = (HERE / "viewer.tpl").read_text()
assert template.count("__DATA__") == 1
(HERE / "viewer.html").write_text(
    template.replace(
        "__DATA__", json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    )
)
