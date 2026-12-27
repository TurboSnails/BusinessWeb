"""Small offline chart for comparing study vs signal weighting."""

import json

from events331 import HERE

NAMES = {
    185: "首次回购",
    215: "大额增持",
    228: "终止减持",
    233: "被动减持",
    234: "高管分批买",
    235: "员工持股退出",
    240: "跨过举牌线",
    310: "股权质押",
    317: "药企注册",
    320: "股权激励",
    323: "政府补助",
    325: "协议转让",
    329: "高管辞职",
}
if __name__ == "__main__":
    data = json.loads((HERE / "results.json").read_text())
    data["names"] = NAMES
    data["sensitivity"] = json.loads((HERE / "sensitivity.json").read_text())
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.tpl")
        .read_text()
        .replace(
            "__DATA__", json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        )
    )
