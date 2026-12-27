"""Encode the manual review separately from the historical decision rule."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
notes = {
    "1215496607": "历史交易价，本次未定",
    "1207326018": "分期转让并放弃表决权，另一期约22.63元",
    "1207404572": "首次转让价格",
    "1207876032": "调整后价格",
    "1208400373": "拟定含税价格",
    "1211244835": "另有表决权委托",
    "1216233257": "引入战略投资者，次日未买到",
    "1205289500": "评级机构转述，扫描页核到过户",
    "1205704685": "跨页多出页码，按页为5.6224",
    "1201061168": "表格单列单价",
    "1201439775": "表格单列单价",
    "1204237512": "货币单位前置",
    "1214297306": "单价省略元字",
    "1212428919": "方括号内单价",
    "1208076541": "协议与参考价格并存",
    "1208188534": "协议与参考价格并存",
}


def check():
    events = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str, "code": str})
    z = pd.read_csv(HERE / "sample.csv", dtype={"id": str})
    picked = events[events.id.isin(z.id) | events.H]
    assert set(notes) <= set(picked.id) and len(picked) == 103
    rows = []
    for r in picked.itertuples():
        status = "本次转让单价或拟定价"
        if r.group == "N":
            status = "未取得唯一报价"
        if r.C:
            status = "过户披露"
        if r.id == "1215496607":
            status = "错读"
        rows.append(
            {
                "id": r.id,
                "code": r.code,
                "group": r.group,
                "review": status,
                "detail": notes.get(r.id, ""),
                "path": r.path,
            }
        )
    clean = picked[picked.H & picked.id.ne("1215496607")]
    d = clean.groupby("day").net.mean()
    usable = clean[clean.ontime & clean.stable]
    out = {
        "net": d.mean(),
        "n": len(clean),
        "days": len(d),
        "usable": len(usable),
        "reached": int(usable.exitPrice.ge(usable["quote"]).sum()),
        "rows": rows,
    }
    (HERE / "review.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    check()
