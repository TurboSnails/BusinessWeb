#!/bin/bash
# Vercel「Ignored Build Step」：退出码 0 = 跳过本次构建，1 = 照常构建。
# 注意（2026-12-01 核实 Vercel 文档 project-settings#ignored-build-step）：被这里跳过（CANCELED）的部署照样计入每日部署额度
# （Hobby 100 次/天）与并发构建名额。所以这个脚本只省构建时间，不省额度；省额度只能少推 main（见 docs/data-maintenance.md「部署预算」）。
# 规则：只改了 docs/ 下没有被 src/ 直接引用的文件（研究报告、SPEC、脚本、中间结果，不进构建产物）→ 跳过（页面内容不变，不影响新鲜度）；
#       只改 public/data/ 或 data-raw/ → 默认构建（VERCEL_SKIP_WINDOW_SECONDS 默认 0）。原先「距上次部署不到 60 分钟就跳过」
#       只会让 Vercel 上的数据晚到下一次部署、却不省额度，2026-12-01 起默认关闭；需要时可在 Vercel 环境变量里设秒数重新打开；
#       其余情况（改了代码、配置、被 src/ 引用的 docs 文件，或任何判断失败）→ 构建。
#       依据：构建从 src/ 以字面路径 import docs/ 下的文件（.md?raw、.json）；另外只有 build-research-registry.mjs 读
#       docs/research/LEDGER.md 与 short-term-studies.csv，这两个单独列出（与 deploy-branch-sync.mjs 同一份清单）。
set -u
WINDOW_SECONDS="${VERCEL_SKIP_WINDOW_SECONDS:-0}"
prev="${VERCEL_GIT_PREVIOUS_SHA:-}"
cur="${VERCEL_GIT_COMMIT_SHA:-HEAD}"

if [ -z "$prev" ]; then echo "没有上次部署的提交，构建"; exit 1; fi
if ! git cat-file -e "${prev}^{commit}" 2>/dev/null; then
  git fetch --quiet --depth=100 origin "$prev" 2>/dev/null || { echo "取不到上次部署的提交，构建"; exit 1; }
fi
changed="$(git diff --name-only "$prev" "$cur" 2>/dev/null)" || { echo "比较失败，构建"; exit 1; }
if [ -z "$changed" ]; then echo "没有文件变化，构建"; exit 1; fi
non_data="$(printf '%s\n' "$changed" | grep -vE '^(public/data/|data-raw/)' | grep -v '^$' || true)"
# src/ 以字面路径引用的 docs 文件（import '…/docs/….md?raw'、'…/docs/….json'）会进构建产物，改它们必须构建
bundled="$(grep -rhoE 'docs/[^'"'"'"?]+' src 2>/dev/null | sort -u || true)"
# 构建脚本直接读的 docs 文件
bundled="${bundled}
docs/research/LEDGER.md
docs/research/short-term-studies.csv"
rest=""
while IFS= read -r f; do
  [ -z "$f" ] && continue
  if printf '%s\n' "$f" | grep -qE '^docs/' && ! printf '%s\n' "$bundled" | grep -qxF "$f"; then continue; fi
  rest="${rest}${f}
"
done <<EOF_CHANGED
$non_data
EOF_CHANGED
if [ -n "$rest" ]; then echo "有代码、配置或页面引用的文档变化，构建"; exit 1; fi
data_changed="$(printf '%s\n' "$changed" | grep -E '^(public/data/|data-raw/)' || true)"
if [ -z "$data_changed" ]; then echo "只改了不进构建产物的 docs 文件，跳过本次构建"; exit 0; fi
if [ "$WINDOW_SECONDS" -le 0 ]; then echo "只改数据，构建（数据跳过窗口未开启：跳过也计入部署额度）"; exit 1; fi
now="$(git show -s --format=%ct "$cur" 2>/dev/null)" || exit 1
then_="$(git show -s --format=%ct "$prev" 2>/dev/null)" || exit 1
if [ $((now - then_)) -ge "$WINDOW_SECONDS" ]; then echo "只改数据，但距上次部署已满 $((WINDOW_SECONDS / 60)) 分钟，构建"; exit 1; fi
echo "只改数据，且距上次部署不到 $((WINDOW_SECONDS / 60)) 分钟，跳过本次构建"
exit 0
