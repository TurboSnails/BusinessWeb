#!/bin/bash
# 深交所数据本机定时刷新（macOS launchd 调用；安装/卸载见 docs/data-maintenance.md「深交所数据本机刷新」）。
# 跑 scripts/market-cycle-local-szse.mjs：融资占比、52 周成交额基准、融资买入额、深市 ETF 份额四个依赖深交所的源；
# 另跑 scripts/ths-etf.mjs（同花顺 ETF 资金页签的深交所份额，云端只能降级用腾讯推断）与
# scripts/us-analyst-ratings.mjs（Yahoo 对云端机房 IP 返回空评级历史），均 2026-12-06 起在本机补跑；
# scripts/silver-physical.mjs（东财白银T+D 对云端常连不上）2026-12-21 起本机补跑；各自单独提交，互不影响。
# 在独立的仓库副本里运行（默认 ~/.businessweb-szse/repo），不碰日常开发目录；
# 每次从 origin/main 建临时工作树，各源独立提交，不覆盖开发目录和副本中的旧文件。
set -euo pipefail
REPO="${SZSE_REPO:-$HOME/.businessweb-szse/repo}"
NODE="${SZSE_NODE:-$(command -v node)}"
export PATH="$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

if [ "${1:-}" = --status ]; then
  base=$(dirname "$REPO")
  if [ ! -f "$base/last-run" ]; then echo '尚未记录运行结果'; exit 1; fi
  cat "$base/last-run"
  if [ -f "$base/status.json" ]; then cat "$base/status.json"; fi
  exit 0
fi

echo "== $(date '+%F %T %Z') 开始"
# 周末不跑（launchd 补跑可能在周末触发）；北京时间判断
DOW=$(TZ=Asia/Shanghai date +%u)
if [ "$DOW" -gt 5 ] && [ -z "${SZSE_FORCE:-}" ]; then echo "北京时间周末，跳过"; exit 0; fi

STATUS_DIR="$(dirname "$REPO")"
mkdir -p "$STATUS_DIR"
STATUS_DIR="$(cd "$STATUS_DIR" && pwd -P)"
# 独立的运行结果标记也覆盖克隆、拉取或创建工作树失败。逐源明细由 Node 脚本写入。
TEMP=""
finish() {
  code=$?
  trap - EXIT
  if [ -n "$TEMP" ]; then
    git -C "$REPO" worktree remove --force "$TEMP/tree" || true
    rmdir "$TEMP" 2>/dev/null || true
  fi
  printf '%s exit=%s\n' "$(date -u '+%FT%TZ')" "$code" > "$STATUS_DIR/last-run.tmp.$$"
  mv "$STATUS_DIR/last-run.tmp.$$" "$STATUS_DIR/last-run"
  exit "$code"
}
trap finish EXIT
if [ ! -d "$REPO/.git" ]; then
  git clone --depth 50 git@github.com:TurboSnails/BusinessWeb.git "$REPO"
fi
git -C "$REPO" fetch -q origin main

# 从刚拉到的版本更新自身，不改用户的工作副本；先检查语法再原子替换。
SELF="${BASH_SOURCE[0]}"
if [ "$(basename "$SELF")" = run.sh ] && [ -z "${SZSE_SELF_UPDATED:-}" ]; then
  next=$(mktemp "$STATUS_DIR/.run.XXXXXXXX")
  git -C "$REPO" show origin/main:scripts/szse-local-refresh.sh > "$next"
  /bin/bash -n "$next"
  if ! cmp -s "$next" "$SELF"; then
    chmod 755 "$next"
    mv "$next" "$SELF"
    SZSE_SELF_UPDATED=1 exec /bin/bash "$SELF" "$@"
  fi
  rm "$next"
fi

TEMP=$(mktemp -d "$STATUS_DIR/refresh.XXXXXXXX")
git -C "$REPO" worktree add -q --detach "$TEMP/tree" origin/main
(
  cd "$TEMP/tree"
  SZSE_TEMP_TREE="$(pwd -P)" "$NODE" scripts/lib/local-refresh.mjs "$STATUS_DIR/status.json"
)
