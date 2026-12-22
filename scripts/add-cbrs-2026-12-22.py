"""把 Cerebras（CBRS）补录进「美股非标普」：写入 public/data/adr.json 的基础行（幂等）。
研究内容在 src/data/coverage202612/holdings.ts，公司数据合并时覆盖基础行。"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from dataset_envelope import read_dataset, rewrap, write_json  # noqa: E402

path = ROOT / 'public/data/adr.json'
doc, rows = read_dataset(path)
row = dict(code='CBRS', name='Cerebras Systems', market='adr', sector='信息技术', batch='信息技术', region='新上市/热门',
           rating='等待证据', headline='整片晶圆 AI 芯片和云算力公司，2026 年 5 月上市，仍在亏损。',
           metrics=[['证券单位', '美国本土公司普通股，不是存托凭证：美国交易的是直接上市普通股']],
           thesis=['长期合同能否按期变成收入和现金流'], risk=['客户集中，现金消耗大'], next=['核对 2026 年四季报'],
           asOf='2026-12-22 首次建档；财报期 2026Q3（期末 2026-09-30）')
if not any(r['code'] == 'CBRS' for r in rows):
    write_json(path, rewrap(doc, rows + [row]))
print(f'adr.json：{len(read_dataset(path)[1])} 家')
