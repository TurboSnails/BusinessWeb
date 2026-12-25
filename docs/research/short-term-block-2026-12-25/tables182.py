"""Render the numeric tables from saved research outputs without selecting rules."""
import json
from pathlib import Path
HERE=Path(__file__).resolve().parent

def render():
    doc=json.loads((HERE/'results.json').read_text())
    stats=doc['results']
    prior=json.loads((HERE/'prior.json').read_text())
    def table(fields,rows):
        line=lambda z:'|'+ '|'.join(map(str,z))+'|'
        return '\n'.join([line(fields.split()),line(['---']+['---:']*(len(fields.split())-1))]+[line(x) for x in rows])
    def f(x):return f'{100*x:+.3f}'
    def p(x):return f'{100*x:.2f}%'
    def n(x):return f'{x:.2f}'
    refs=['style','industry','tape']
    labels=['全部','溢价','深折价','机构净买','机构净卖','净买且溢价','净买且深折价','大额净买','净买且平价','重复净买']
    def low(x,col):return min(x[ref][col] for ref in refs)
    first=table('规则 可比笔数 日期 毛均 净均 胜率 风格差 行业差 量价差 最低t Holm校正p',
        [[k+' '+label,x['n'],x['days'],f(x['gross']),f(x['net']),p(x['win']),
          *[f(x[ref]['mean']) for ref in refs],n(low(x,'t_hac')),f"{x['holm']:.4f}"] for (k,x),label in zip(stats.items(),labels,strict=True)])
    stresses=table('规则 覆盖率 2017前 2017起 去十天 晚一天 双滑点 归零 代码70% 代码30% 按笔',
        [[k,p(x['n']/x['signals']),*[f(low(x,c)) for c in 'before after skip10 late double lost explore validate weighted'.split()]]
         for k,x in stats.items()])
    orders=table('规则 比价笔数 开盘相对大宗 开盘相对前收 账户买入笔数 年化 最大回撤 平均仓位 期末持仓数',
        [[k,x['quote']['n'],f(x['quote']['median']),f(x['quote']['open_vs_close']),x['account']['counts']['buys'],
          f(x['account']['cagr']),f(x['account']['maxdd']),p(x['account']['mean_exposure']),x['account']['end_positions']] for k,x in stats.items()])
    direction=table('形态 截止日 可辨方向 命中数 净买占比 未命中占比 可匹配数 匹配命中 匹配对照 差值',
        [[k,when,x['total'],x['hits'],p(x['yes']),p(x['no']),x['pairs'],p(x['treated']),p(x['control']),f(x['difference'])]
         for k in ['P0','P2'] for when,x in [('当日',doc['directions'][k]),('前一日',prior[k])]])
    return f'''# L-182 数据表

分析口径和证据边界见[研究报告](RESULTS.md)。表内正负收益数值为百分数，差值为百分点。

## 机构专用席位净买入占比

仅在机构净额非零且具备对应阴阳结构的沪深大宗成交股票日中比较。匹配使用事件年份、市场、事件日涨幅正负和折溢价档，按形态命中笔数加权。

{direction}

## 十个交易日回报

同日等权，再跨日期平均。胜率按有成交的可比交易统计。三列差值均为信号净均减同日对照毛均。最低 t 取三组中最小值，校正 p 用最弱证据再对十条规则调整。

{first}

## 压力下的最小差值

各列单独取三个对照的最小差值，最弱对照可能变化。去掉最好的十个相对表现日。卖不出归零仅对顺延二十天仍未卖出的标的施加。

{stresses}

## 次日价格和百万元账户

第一列价格为次日可买开盘相对当日金额加权大宗价的中位数，第二列为同批开盘相对前收的均值。两项均剔除参考价不连续的记录。每个账户单独执行全部合格信号，含无法构成统计对照的股票。资金闲置不计收益。

{orders}
'''

if __name__=='__main__': (HERE/'TABLES.md').write_text(render())
