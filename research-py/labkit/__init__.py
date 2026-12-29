"""labkit：BusinessWeb 的共用研究内核。

流程：查重 → 立项 → 体检 → 冻结 → 计算 → 复算 → 判定 → 前推。
用法见 docs/research/RESEARCH-WORKFLOW.md；设计见 openspec/changes/archive/2026-12-29-add-research-kernel/design.md。
截面因子与锁箱仍在 factorlab，这里只调用它的公开入口。
"""
