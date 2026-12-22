"""已知答案测试：引擎指标、成本、安慰剂方向、危机段。"""
import sys; sys.path.insert(0, __file__.rsplit('/', 1)[0])
from lib import *
# 1) 4 个月：+10%, -20%, +25%, +10% -> 净值 1.1,.88,1.1,1.21；MDD -20%
d = pd.to_datetime(['2020-01-31','2020-02-29','2020-03-31','2020-04-30','2020-05-31']); r = [.1,-.2,.25,.1]
s = stats(d, r, np.zeros(4)); y = 121/365.25
assert abs(s['mdd'] + .2) < 1e-12 and abs(s['cagr'] - (1.21**(1/y)-1)) < 1e-9
# 2) 择时成本：0->1->0->0.5；成本 1%。手算：
#  期1 换手1: .99*1.1=1.089；期2 换手1: .99*1.0(现金0)=.99；期3 换手.5: .995*(.5*1.25+.5)=1.119375
o, t = timing_path([1,0,.5], [.1,-.2,.25], [0,0,0], .01)
assert np.allclose(1+o, [1.089,.99,.995*1.125]) and np.allclose(t,[1,1,.5])
# 3) 漂移：恒定 50% 目标，第一期资产 +100% 后权重漂到 2/3，换手应为 1/6
o, t = timing_path([.5,.5], [1.0,0.0], [0,0], 0.0, w_prev=.5)
assert np.allclose(t,[0,1/6]) and np.allclose(nav_of(o)[-1],1.5)
# 4) 危机段：1 -> .7 -> 1.05 -> .99
e = episodes(np.array([1,.8,.7,.9,1.05,1.0,.99]), .2); assert e == [(0,2)], e
# 5) 有前视的完美信号：安慰剂 p 应极小；随机信号 p 应不极端
rng=np.random.default_rng(1); T=600; rr=rng.normal(0,.02,T); dd=pd.bdate_range('2015-01-01',periods=T+1)
z=np.zeros(T); p,_=shift_placebo((rr>0)*1.,rr,z,0,rr,dd,n=500); assert p<.01,p
p2=[shift_placebo((rng.normal(size=T)>0)*1.,rr,z,0,rr,dd,n=200)[0] for _ in range(20)]; assert .2<np.mean(p2)<.8,np.mean(p2)
# 6) 判定边界
assert judge(dict(cagr=.10,mdd=-.3),dict(cagr=.105,mdd=-.4))['pass'] and not judge(dict(cagr=.05,mdd=-.1),dict(cagr=.07,mdd=-.5))['pass']
print('engine OK')
# 7) drift_path：只在 reb 日调仓。50% 起步、成本 1%：期1 换手 .5 -> .995*(.5*2+.5)=1.4925，权重漂到 2/3；
#    期2 不调仓，实际权重 2/3，收益 -30% -> .8；期3 调回 50%：漂移权重 (2/3*.7)/.8=.583333，换手 .083333，收益 +10% -> (1-.00083333)*1.05
o, t, a = drift_path([.5, .5, .5], [True, False, True], [1.0, -.3, .1], [0, 0, 0], .01)
assert np.allclose(1 + o, [.995 * 1.5, .8, (1 - .01 / 12) * 1.05]) and np.allclose(a, [.5, 2 / 3, .5]) and np.allclose(t, [.5, 0, 1 / 12])
# 8) month_placebo：完美月度信号 p 应等于最小值 1/月数；随机信号平均 p 不极端
M = 60; mr = rng.normal(0, .08, M); dm = pd.date_range('2015-01-31', periods=M + 1, freq='ME'); z = np.zeros(M); one = np.ones(M, bool)
p, k = month_placebo((mr > 0) * 1., np.arange(M), one, mr, z, 0, mr, dm); assert k == M - 1 and abs(p - 1 / M) < 1e-12, p
q = np.mean([month_placebo((rng.normal(size=M) > 0) * 1., np.arange(M), one, mr, z, 0, mr, dm)[0] for _ in range(30)]); assert .3 < q < .7, q
print('drift / month_placebo OK')
