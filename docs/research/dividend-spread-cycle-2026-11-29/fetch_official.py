"""保存中证官网沪深 300 最新估值与股息率，供还原口径核对。"""
import hashlib
import json
from pathlib import Path

import akshare as ak

HERE = Path(__file__).resolve().parent
OUT = HERE / "official-dividend.json"


def main() -> None:
    frame = ak.index_value_csindex(symbol="000300")
    rows = [{
        "date": str(row["日期"]),
        "pe1": row["市盈率1"],
        "pe2": row["市盈率2"],
        "dy1": row["股息率1"],
        "dy2": row["股息率2"],
    } for _, row in frame.iterrows()]
    rows.sort(key=lambda row: row["date"])
    payload = {
        "source": "中证指数官网 000300indicator.xls，经 AkShare index_value_csindex",
        "url": "https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/indicator/000300indicator.xls",
        "rows": rows,
    }
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    OUT.write_text(text, encoding="utf-8")
    print(json.dumps({"rows": len(rows), "first": rows[0], "last": rows[-1], "sha256": hashlib.sha256(text.encode()).hexdigest()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
