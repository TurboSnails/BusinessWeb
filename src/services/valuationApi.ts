import type {
  Backend,
  BackendInfo,
  ModelOption,
  SecurityIdentity,
  FinancialSnapshot,
  ValuationReport,
} from "../features/valuation";
import { bridgeBase, ensureBridge, hostedPage } from "./localBridge";
export { hostedPage };
const base = bridgeBase;
let token = "";
async function request<T>(
  path: string,
  body?: unknown,
  retry = true,
): Promise<T> {
  if (body !== undefined && !token) await connectValuation();
  // 只给查询设置超时，避免把已经受理的任务误报为启动失败。
  const timeout = path === "/health" ? 5000 : path.startsWith("/models?") ? 35000 : 15000;
  const signal = body === undefined && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeout) : undefined;
  const response = await fetch(base + path, {
    signal,
    method: body === undefined ? "GET" : "POST",
    headers:
      body === undefined
        ? {}
        : { "Content-Type": "application/json", "X-Valuation-Token": token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => {
    if (signal?.aborted) throw new Error("本地服务响应超时，请重试");
    throw new Error("连接中断，请检查本机估值服务后重新连接");
  });
  const value = await response.json().catch(() => {
    throw new Error("本机估值服务未返回有效数据，请检查服务后重试");
  });
  if (response.status === 403 && body !== undefined && retry) {
    await connectValuation();
    return request<T>(path, body, false);
  }
  if (!response.ok) throw Object.assign(new Error(value.error || "本地服务请求失败"), { status: response.status });
  return value as T;
}
export async function connectValuation(opts: { launch?: boolean; auto?: boolean } = {}) {
  // 线上页面：先走连接状态机（必要时唤起本地服务），再取 token。
  // launch:false 只探测不唤起：页面打开时自动连接用它——浏览器不允许无用户手势唤起自定义协议，
  // 自动唤起只会被拦截并白等 8 秒；读者点「重新连接」时再唤起。
  // auto:true 是页面打开时的自动连接：只有该浏览器连上过才探测，否则返回 idle 状态、不访问本机（见 ensureBridge）。
  if (hostedPage) {
    const state = await ensureBridge({ launch: opts.launch, auto: opts.auto });
    if (state.kind !== "connected")
      throw Object.assign(new Error("本地服务未连接"), { bridgeState: state });
  }
  const health = await request<{ ok: boolean; token: string; version?: number; features?: string[]; bridgeVersion?: string | null }>("/health");
  token = health.token;
  return health;
}
export const fetchBackends = () => request<BackendInfo[]>("/backends?quick=1");
export const fetchModels = (backend: Backend, refresh = false) =>
  request<ModelOption[]>(`/models?backend=${backend}&refresh=${refresh}`);
/** 兼容仍在使用旧本机服务的浏览器。先按代码查，再按市场过滤，避免选错上市地。 */
export function parseSecurityQuery(query: string) {
  const text = query.trim();
  const qualified = /^(cn|hk|us)[:：]\s*(.+)$/i.exec(text);
  const symbol = qualified?.[2] ?? text;
  const suffix = /^(\d{1,6})\.(HK|SS|SH|SZ|BJ)$/i.exec(symbol);
  const market = qualified?.[1].toLowerCase() ??
    (suffix ? (suffix[2].toUpperCase() === "HK" ? "hk" : "cn") : undefined);
  let term = suffix?.[1] ?? symbol;
  if ((!market || market === "hk") && /^\d{1,5}$/.test(term)) term = term.padStart(5, "0");
  return { market, term };
}
export async function searchCompanies(query: string) {
  const { market, term } = parseSecurityQuery(query);
  const matches = await request<SecurityIdentity[]>("/companies?q=" + encodeURIComponent(term));
  return market ? matches.filter((s) => s.market === market) : matches;
}
export const startValuation = (input: {
  security: SecurityIdentity;
  backend: Backend;
  modelId: string;
  snapshot?: FinancialSnapshot;
}) => request<{ id: string; state: string }>("/jobs", input);
export const cancelValuation = (id: string) =>
  request("/jobs/" + id + "/cancel", {});
export const getValuation = (id: string) =>
  request<{
    state: string;
    report: ValuationReport | null;
    error: string | null;
  }>("/jobs/" + id);
export interface JobEvent {
  id: number;
  jobId: string;
  type: string;
  stage: string;
  at?: string;
  payload: {
    message?: string;
    /** activity 事件：模型累计输出字数与最近一段输出 */
    chars?: number;
    preview?: string;
    error?: string;
    snapshot?: FinancialSnapshot;
    report?: ValuationReport;
  };
}
export function subscribeValuation(
  id: string,
  onEvent: (event: JobEvent) => void,
  onError: (closed: boolean) => void,
) {
  return subscribeJob(`/jobs/${id}/events`, onEvent, onError);
}
function subscribeJob(
  path: string,
  onEvent: (event: JobEvent) => void,
  onError: (closed: boolean) => void,
) {
  const stream = new EventSource(base + path);
  stream.onmessage = (message) => {
    try {
      const event = JSON.parse(message.data) as JobEvent;
      onEvent(event);
      if (["completed", "cancelled", "failed"].includes(event.type))
        stream.close();
    } catch {
      stream.close();
      onError(true);
    }
  };
  stream.onerror = () => onError(stream.readyState === EventSource.CLOSED);
  return () => stream.close();
}

// ── 宏观温度「AI 解读」：同一个本地服务，独立任务队列 ──
export interface MacroInterpretation {
  summary: string;
  changes: { indicator: string; direction: "变好" | "变坏" | "持平"; evidence: string }[];
  analogs: { period: string; similar: string; different: string }[];
  watch: { item: string; trigger: string }[];
  caveats: string;
}
export interface MacroInterpretationResult {
  interpretation: MacroInterpretation;
  asOf: string | null;
  stage: string | null;
  execution: { backend: Backend; requestedModelId: string; resolvedModelId?: string | null; cliVersion?: string };
  createdAt: string;
}
export const startMacroInterpretation = (input: { backend: Backend; modelId: string; digest: unknown }) =>
  request<{ id: string; state: string }>("/macro/jobs", input);
export const cancelMacroInterpretation = (id: string) => request("/macro/jobs/" + id + "/cancel", {});
export const getMacroInterpretation = (id: string) =>
  request<{ state: string; report: MacroInterpretationResult | null; error: string | null }>("/macro/jobs/" + id);
export const subscribeMacroInterpretation = (id: string, onEvent: (event: JobEvent) => void, onError: () => void) =>
  subscribeJob(`/macro/jobs/${id}/events`, onEvent, onError);
