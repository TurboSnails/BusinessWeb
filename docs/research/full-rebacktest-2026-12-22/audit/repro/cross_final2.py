"""终审补充：A 股部分按方案写法「每年恢复各半」重算；扣成本后失守的起点；和「持有 + 同样的转债、A 股」比；规则④ 11-27 的状态；1987 年起各条对标普。"""
import sys; from pathlib import Path; sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).parent)); from cross_final import *
N = G.H / 'cn/series'; YR, PY_ = G.nav(N / 'L-152_yearly.csv'), G.nav(N / 'L-152_proxy-yearly.csv')
if __name__ == '__main__':
    line('一半 不恢复', mix(.5), X); line('一半 每年恢复', mix(.5), PY_, C, YR); line('一半 每年恢复 真实成本', mix(.5), cut(PY_, .01), cut(C, .013), cut(YR, .0097)); line('一半 不恢复 只扣0.5', mix(.5), cut(X, .005)); line('R2 55%', mix(.55), X); line('R2 40% 真实成本', mix(.4), cut(X, .01), cut(C, .013), cut(AL, .0097)); line('R2 45% 真实成本', mix(.45), cut(X, .01), cut(C, .013), cut(AL, .0097))
    p, w = [(H, 1), (R, 1), (cut(X, .01), 0)], [.4, .4, .2]; print('扣成本 逐起点', [(y + 1, f(diff(p, w, *B2, f'{y}-12-31'))) for y in Y])
    for a in ('2005-12-30', '2009-12-31', '2015-12-31'): print('对「标普 80 + 同样的 A 股代理」', a, f(diff([(H, 1), (R, 1), (X, 0)], [.4, .4, .2], [(H, 1), (X, 0)], [.8, .2], a)))
    print('短窗口', f(diff([(H, 1), (R, 1), (C, 0), (AL, 0)], [.4, .4, .1, .1], [(H, 1), (C, 0), (AL, 0)], [.8, .1, .1], '2019-12-31')))
    for n in ('L-004_etf4', 'L-004_etf4-510880'): s = pd.read_csv(N / f'{n}.csv', index_col=0).iloc[:, -1]; k = s[s > 0]; print(n, '最后持仓日', k.index[-1], '末日仓位', s.iloc[-1], s.index[-1])
