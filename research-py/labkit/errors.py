"""labkit 的错误类型与命令行退出码。"""

from __future__ import annotations

EXIT_OK = 0          # 正常（含「发现数据修订」）
EXIT_ERROR = 1       # 输入或环境错误（含日历未知）
EXIT_FROZEN = 2      # 已冻结或已写入的内容被改写
EXIT_REFUSED = 3     # 护栏拒绝（未冻结、冷却、前视、体检严重项）
EXIT_MISMATCH = 4    # 独立复算不一致


class LabError(Exception):
    exit_code = EXIT_ERROR


class Refused(LabError):
    """研究护栏拒绝继续。"""
    exit_code = EXIT_REFUSED


class CalendarUnknown(LabError):
    """不知道下一个交易日，无法判断今天是不是决策日。状态停在前一天。"""


class MissingPrice(LabError):
    """需要的价格不存在，且顺延超过上限。引擎从不插值。"""


class HashMismatch(LabError):
    """输入文件与锁定时的哈希不同。"""


class LookaheadError(LabError):
    """读取了决策时点之后的数据，或重放发现决策依赖未来。"""
    exit_code = EXIT_REFUSED


class SameBarError(LabError):
    """信号与成交用同一根收盘，且没有写明理由。"""
    exit_code = EXIT_REFUSED


class LeverageError(LabError):
    """权重之和超过 1 或出现负权重，且没有写明理由。"""
    exit_code = EXIT_REFUSED


class NonDeterministic(LabError):
    """相同输入跑两次结果不同。"""
    exit_code = EXIT_REFUSED


class NotFrozen(LabError):
    """预注册没有冻结，或冻结后受保护的文件变了。"""
    exit_code = EXIT_REFUSED


class FrozenViolation(LabError):
    """已写入的前推行或已冻结内容被改写。"""
    exit_code = EXIT_FROZEN


class ReplicationMismatch(LabError):
    """第二实现与主实现的差超过阈值。"""
    exit_code = EXIT_MISMATCH
