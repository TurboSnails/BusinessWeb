"""把 Snowflake（SNOW）、MongoDB（MDB）、Anthropic（ANT）补录进「美股非标普」：写入 public/data/adr.json 的基础行（幂等）。
研究内容在 src/data/coverage202612/priorityAiNew.ts，公司数据合并时覆盖基础行。"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from dataset_envelope import read_dataset, rewrap, write_json  # noqa: E402

path = ROOT / 'public/data/adr.json'
doc, rows = read_dataset(path)
UNIT = '美国本土公司普通股，不是存托凭证：美国交易的是直接上市普通股'
base = [
    dict(code='SNOW', name='Snowflake', rating='等待证据', headline='帮企业在云上存数据、算数据的公司，扣掉员工股票后还在亏。', sector='信息技术',
         thesis=['收入加快能不能换来真正的利润'], risk=['按用量收费，客户一省钱收入就慢'], next=['核对 2027 财年四季报'], asOf='2026-12-26 首次研究；财报期截至 2026-10-31'),
    dict(code='MDB', name='MongoDB', rating='观察', headline='卖存放应用数据的数据库，账面已经赚钱，增长在放慢。', sector='信息技术',
         thesis=['云上版本的增长能不能守住'], risk=['增长放慢，首席执行官还没定'], next=['核对 2027 财年四季报'], asOf='2026-12-26 首次研究；财报期截至 2026-10-31'),
    dict(code='ANT', name='Anthropic', rating='等待证据', headline='做 Claude 的 AI 公司，2026 年 11 月上市，算力账单极大。', sector='信息技术',
         thesis=['付完算力账单以后能剩下多少钱'], risk=['模型降价，算力长约固定要付'], next=['核对上市后第一份年报'], asOf='2026-12-26 首次研究；财报期 2026Q3（期末 2026-09-30）'),
]
have = {r['code'] for r in rows}
new = [dict(code=r['code'], name=r['name'], market='adr', sector=r['sector'], batch=r['sector'], region='新上市/热门', rating=r['rating'], headline=r['headline'],
            metrics=[['证券单位', UNIT]], thesis=r['thesis'], risk=r['risk'], next=r['next'], asOf=r['asOf']) for r in base if r['code'] not in have]
if new:
    write_json(path, rewrap(doc, rows + new))
print(f'adr.json：{len(read_dataset(path)[1])} 家，这次新增 {len(new)} 家')
