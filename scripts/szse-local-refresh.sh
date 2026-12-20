#!/bin/bash
# 深交所数据本机定时刷新（macOS launchd 调用；安装/卸载见 docs/data-maintenance.md「深交所数据本机刷新」）。
# 跑 scripts/market-cycle-local-szse.mjs：融资占比、52 周成交额基准、融资买入额、深市 ETF 份额四个依赖深交所的源；
# 另跑 scripts/ths-etf.mjs（同花顺 ETF 资金页签的深交所份额，云端只能降级用腾讯推断）与
# scripts/us-analyst-ratings.mjs（Yahoo 对云端机房 IP 返回空评级历史），均 2026-12-06 起在本机补跑；
# scripts/silver-physical.mjs（东财白银T+D 对云端常连不上）2026-12-21 起本机补跑；各自单独提交，互不影响。
# 在独立的仓库副本里运行（默认 ~/.businessweb-szse/repo），不碰日常开发目录；
# 每次先对齐 origin/main，只提交牛熊周期的两个数据文件，推送失败时 rebase 重试。
set -euo pipefail
REPO="${SZSE_REPO:-$HOME/.businessweb-szse/repo}"
NODE="${SZSE_NODE:-$(command -v node)}"
export PATH="$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

echo "== $(date '+%F %T %Z') 开始"
# 周末不跑（launchd 补跑可能在周末触发）；北京时间判断
DOW=$(TZ=Asia/Shanghai date +%u)
if [ "$DOW" -gt 5 ] && [ -z "${SZSE_FORCE:-}" ]; then echo "北京时间周末，跳过"; exit 0; fi

if [ ! -d "$REPO/.git" ]; then
  mkdir -p "$(dirname "$REPO")"
  git clone --depth 50 git@github.com:TurboSnails/BusinessWeb.git "$REPO"
fi
cd "$REPO"
git fetch -q origin main
git checkout -q -B main origin/main

# 自更新：launchd 跑的是复制出来的 run.sh，仓库里的脚本改了之后旧副本不会跟着变
# （12-06 加的同花顺、美股评级补跑就因此一直没在本机跑）。有差异就覆盖自身并重跑一次。
SELF="${BASH_SOURCE[0]}"
# 只对复制出的 run.sh 生效，直接在开发目录跑本脚本时不改写自身
if [ "$(basename "$SELF")" = run.sh ] && [ -z "${SZSE_SELF_UPDATED:-}" ] && [ -f scripts/szse-local-refresh.sh ] && ! cmp -s scripts/szse-local-refresh.sh "$SELF"; then
  cp scripts/szse-local-refresh.sh "$SELF" && chmod +x "$SELF"
  echo "run.sh 已更新为仓库最新版，重跑"
  SZSE_SELF_UPDATED=1 exec /bin/bash "$SELF" "$@"
fi

# 深交所失败不中断：后面的美股评级照常跑（采集脚本只在全部完成后原子写入，失败时文件不变）
"$NODE" scripts/market-cycle-local-szse.mjs || echo "深交所本机刷新失败" >&2

git add public/data/market-cycle-auto.json public/data/market-cycle-report.json
if git diff --cached --quiet; then echo "深交所：无新数据"; else
  git -c user.name='szse-local-bot' -c user.email='szse-local-bot@users.noreply.github.com' \
    commit -q -m "data(cycle): 深交所成交额与融资占比本机刷新 $(TZ=Asia/Shanghai date +%F)"
fi

# 同花顺 ETF 资金：深交所份额（云端降级为腾讯推断，本机取官方值并修订前几日）。失败只记日志
if "$NODE" scripts/ths-etf.mjs; then
  git add public/data/ths-tab-etf.json data-raw/ths-tab-etf
  if ! git diff --cached --quiet; then
    git -c user.name='szse-local-bot' -c user.email='szse-local-bot@users.noreply.github.com' \
      commit -q -m "data(ths): ETF 资金深交所份额本机刷新 $(TZ=Asia/Shanghai date +%F)"
  fi
else
  echo "同花顺 ETF 资金本机刷新失败（不影响其他数据）" >&2
fi

# 美股分析师评级（Yahoo 云端取不到）：失败只记日志
if "$NODE" scripts/us-analyst-ratings.mjs; then
  git add public/data/us-analyst-ratings.json
  if ! git diff --cached --quiet; then
    git -c user.name='szse-local-bot' -c user.email='szse-local-bot@users.noreply.github.com' \
      commit -q -m "data(us-data-center): 分析师评级变动本机刷新 $(TZ=America/New_York date +%F)"
  fi
else
  echo "美股评级本机刷新失败（不影响深交所数据）" >&2
fi

# 白银实物市场（2026-12-21 起）：东财 push2his 对云端运行器常连不上，上海溢价在本机补跑；
# 云端 macro-snapshot 照常更新租赁利率。脚本只覆盖最近 10 个交易日、旧行保留，失败只记日志
if "$NODE" scripts/silver-physical.mjs; then
  git add public/data/silver-physical.json
  if ! git diff --cached --quiet; then
    git -c user.name='szse-local-bot' -c user.email='szse-local-bot@users.noreply.github.com' \
      commit -q -m "data(macro): 白银实物市场本机刷新 $(TZ=Asia/Shanghai date +%F)"
  fi
else
  echo "白银实物市场本机刷新失败（不影响其他数据）" >&2
fi

if [ "$(git rev-list --count origin/main..HEAD)" = 0 ]; then echo "无新数据，不推送"; exit 0; fi
for attempt in 1 2 3; do
  if git push -q origin main; then echo "已推送"; exit 0; fi
  git fetch -q origin main
  git rebase -q -X theirs origin/main
done
echo "推送失败" >&2
exit 1
