import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Valuation from "./Valuation";
it("explains how to start the local service when disconnected", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("连接失败")));
  render(
    <MemoryRouter>
      <Valuation />
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(screen.getByText(/npm run valuation:server/)).toBeTruthy(),
  );
  expect(screen.getByRole("heading", { name: "公司估值工作台" })).toBeTruthy();
  expect(screen.getByText("输入公司名，就能粗算值多少钱")).toBeTruthy();
  const form = screen.getByLabelText("公司名称或代码").closest("details") as HTMLDetailsElement;
  expect(form.open).toBe(false);
  vi.unstubAllGlobals();
});
it("服务没开时，给出带着同一家公司的 DCF 计算器入口", async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("连接失败")));
  render(
    <MemoryRouter initialEntries={["/valuation?market=hk&code=00700"]}>
      <Valuation />
    </MemoryRouter>,
  );
  const link = await screen.findByRole("link", { name: /查公司并估算/ });
  expect(screen.getByTestId("valuation-summary").textContent).toContain("查得到财报时，可以估一个参考价。查不到，可以自己填数。");
  const url = new URL(`http://x${link.getAttribute("href")}`);
  expect(url.pathname).toBe("/dcf");
  expect(url.searchParams.get("code")).toBe("00700");
  expect(url.searchParams.get("market")).toBe("hk");
  expect(url.searchParams.get("currency")).toBe("HKD");
  vi.unstubAllGlobals();
});
it("selects a specific backend model and confirms a company identity", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.endsWith("/health")
          ? { ok: true, token: "test" }
          : url.includes("/backends")
            ? [
                {
                  id: "codex",
                  installed: true,
                  cliVersion: "1",
                  canListModels: true,
                },
              ]
            : url.includes("/models")
              ? [
                  {
                    backend: "codex",
                    modelId: "gpt-specific",
                    displayName: "GPT Specific",
                    availability: "discovered",
                    isDefault: false,
                  },
                ]
              : url.includes("/companies")
                ? [
                    {
                      market: "us",
                      code: "AAPL",
                      name: "Apple",
                      quoteCurrency: "USD",
                      exchange: "US",
                    },
                  ]
                : { id: "job", state: "queued" },
    })),
  );
  render(
    <MemoryRouter>
      <Valuation />
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(screen.getByRole("option", { name: /GPT Specific/ })).toBeTruthy(),
  );
  // 连上服务：表单直接展开，不出「要装服务」那张卡
  expect((screen.getByLabelText("公司名称或代码").closest("details") as HTMLDetailsElement).open).toBe(true);
  expect(screen.queryByTestId("valuation-summary")).toBeNull();
  fireEvent.change(screen.getByLabelText("公司名称或代码"), {
    target: { value: "Apple" },
  });
  fireEvent.click(screen.getByRole("button", { name: "查找公司" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Apple · AAPL/ })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole("button", { name: /Apple · AAPL/ }));
  expect(
    screen.getByRole("button", { name: "开始估值" }).hasAttribute("disabled"),
  ).toBe(false);
  vi.unstubAllGlobals();
});

// ── 离开再回来：恢复进行中的任务、显示分析进度、保留最近一次结果 ──
import fixture from "../features/valuation/report.fixture.json";
import { act } from "@testing-library/react";

class FakeEventSource {
  static last: FakeEventSource | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.last = this;
  }
  send(event: object) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
  close() {}
}

const service = (job: object) =>
  vi.fn(async (url: string) => ({
    ok: true,
    json: async () =>
      url.endsWith("/health")
        ? { ok: true, token: "t" }
        : url.includes("/backends")
          ? [{ id: "codex", installed: true, cliVersion: "1", canListModels: true }]
          : url.includes("/models")
            ? []
            : job,
  }));

it("回到页面时接上进行中的任务：恢复公司、步骤，并显示模型输出进度", async () => {
  sessionStorage.clear();
  sessionStorage.setItem(
    "valuation-job",
    JSON.stringify({ id: "job1", security: fixture.snapshot.security, backend: "codex", startedAt: Date.now() - 65_000 }),
  );
  vi.stubGlobal("fetch", service({ id: "job1", state: "analyzing" }));
  vi.stubGlobal("EventSource", FakeEventSource);
  render(<MemoryRouter><Valuation /></MemoryRouter>);
  expect(screen.getByText(/已选择 AAPL/)).toBeTruthy();
  await waitFor(() => expect(FakeEventSource.last?.url).toContain("job1"));
  act(() => {
    FakeEventSource.last!.send({ id: 1, jobId: "job1", type: "analyzing", stage: "analyzing", payload: { message: "本地CLI正在生成三情景假设" }, at: "2026-10-05T08:00:00Z" });
    FakeEventSource.last!.send({ id: 2, jobId: "job1", type: "activity", stage: "analyzing", payload: { message: "模型正在推理", chars: 1234, preview: "先看收入增速" }, at: "2026-10-05T08:00:05Z" });
  });
  expect(screen.getByRole("list", { name: "估值进度" }).textContent).toContain("模型分析");
  expect(screen.getByText(/模型已输出 1,234 字/)).toBeTruthy();
  expect(screen.getByText(/先看收入增速/)).toBeTruthy();
  expect(screen.getByText(/已用时 1:0\d/)).toBeTruthy();
  expect(screen.getByRole("list", { name: "运行记录" }).textContent).toContain("模型正在推理");
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it("估值完成后离开再回来，仍显示刚才的结果", async () => {
  sessionStorage.clear();
  sessionStorage.setItem("valuation-last", JSON.stringify(fixture));
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("离线")));
  render(<MemoryRouter><Valuation /></MemoryRouter>);
  expect(screen.getByText(/已选择 AAPL/)).toBeTruthy();
  expect((screen.getByLabelText("公司名称或代码") as HTMLInputElement).value).toBe("AAPL");
  const link = screen.getByRole('link', { name: /到综合估值比较/ })
  expect(link.getAttribute('href')).toBe('/invest/comprehensive-valuation?market=us&code=AAPL')
  const denied = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  fireEvent.click(link)
  expect(screen.getByText(/无法暂存报告/)).toBeTruthy()
  denied.mockRestore()
  expect(screen.queryByText("已取得的财务资料")).toBeNull(); // 有结果时显示结果而不是中间资料
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it("公司链接按市场和代码恢复报告，离线 DCF 沿用目标证券", async () => {
  sessionStorage.clear();
  sessionStorage.setItem("valuation-last", JSON.stringify(fixture));
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("离线")));
  try {
    render(<MemoryRouter initialEntries={["/valuation?market=hk&code=AAPL"]}><Valuation /></MemoryRouter>);
    await screen.findByText("无法连接本地估值服务");
    expect(screen.queryByText(/已选择 AAPL/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "模型结果对比" })).toBeNull();
    expect(screen.getByRole("link", { name: /查公司并估算/ }).getAttribute("href")).toContain("market=hk");
    expect(sessionStorage.getItem("valuation-last")).toBe(JSON.stringify(fixture));
  } finally {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});

it("打开另一家公司时保留原任务，主动返回后才接上原任务", async () => {
  sessionStorage.clear();
  const job = JSON.stringify({ id: "previous-job", security: fixture.snapshot.security });
  sessionStorage.setItem("valuation-job", job);
  const api = service({ state: "analyzing" });
  vi.stubGlobal("fetch", api);
  vi.stubGlobal("EventSource", FakeEventSource);
  try {
    render(<MemoryRouter initialEntries={["/valuation?market=hk&code=00700"]}><Valuation /></MemoryRouter>);
    await screen.findByText("本地服务已连接");
    expect((screen.getByLabelText("公司名称或代码") as HTMLInputElement).value).toBe("hk:00700");
    expect(screen.queryByText(/已选择 AAPL/)).toBeNull();
    expect(api.mock.calls.some(([url]) => url.includes("/jobs/previous-job"))).toBe(false);
    expect(sessionStorage.getItem("valuation-job")).toBe(job);
    fireEvent.click(screen.getByRole("link", { name: "查看上一次任务" }));
    await waitFor(() => expect(FakeEventSource.last?.url).toContain("/jobs/previous-job/events"));
    expect(screen.getByText(/已选择 AAPL/)).toBeTruthy();
  } finally {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});

const codex = { id: "codex", installed: true };
const claude = { id: "claude", installed: true };
const defaultModel = { modelId: "default", displayName: "CLI 默认", isDefault: true };
function workspaceApi(models: (url: string) => unknown, backends = [codex, claude]) {
  const api = vi.fn(async (url: string, _init?: RequestInit) => ({
    ok: !url.endsWith("/jobs"),
    json: async () => {
      if (url.endsWith("/health")) return { ok: true, token: "test" };
      if (url.endsWith("/backends?quick=1")) return backends;
      if (url.includes("/models?")) return models(url);
      if (url.endsWith("/companies?q=00700")) return [
        { market: "cn", code: "00700", name: "不匹配" },
        { market: "hk", code: "00700", name: "腾讯", quoteCurrency: "HKD" },
      ];
      return { error: "任务启动失败" };
    },
  }));
  vi.stubGlobal("fetch", api);
  return api;
}

it("港股链接限定市场，旧 CLI 的慢响应不能覆盖新选择，刷新后失效的模型需确认", async () => {
  localStorage.clear();
  sessionStorage.clear();
  let resolve!: (items: unknown[]) => void;
  const delayed = new Promise<unknown[]>(done => { resolve = done; });
  const api = workspaceApi(url => url.includes("backend=codex") ? delayed :
    url.includes("refresh=true") ? [defaultModel] : [defaultModel, { modelId: "sonnet", displayName: "Sonnet" }]);
  try {
    render(<MemoryRouter initialEntries={["/valuation?market=hk&code=00700"]}><Valuation /></MemoryRouter>);
    await waitFor(() => expect(api.mock.calls.some(([url]) => url.includes("backend=codex"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "查找公司" }));
    await screen.findByText(/已选择 腾讯 · HK · 00700/);
    const start = screen.getByRole("button", { name: "开始估值" }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/本地 CLI/), { target: { value: "claude" } });
    await screen.findByRole("option", { name: "Sonnet" });
    const model = screen.getByLabelText("模型版本") as HTMLSelectElement;
    fireEvent.change(model, { target: { value: "sonnet" } });
    await act(async () => resolve([{ modelId: "old", displayName: "Old model" }]));
    expect(model.value).toBe("sonnet");
    expect(start.disabled).toBe(false);
    fireEvent.click(screen.getByLabelText("刷新模型版本"));
    await screen.findByText(/未找到可沿用的模型/);
    expect(start.disabled).toBe(true);
    expect(model.value).toBe("");
    fireEvent.change(model, { target: { value: "manual" } });
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("具体模型 ID"), { target: { value: "sonnet" } });
    expect(start.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText(/本地 CLI/), { target: { value: "codex" } });
    await screen.findByRole("option", { name: "Old model" });
    expect(screen.queryByLabelText("具体模型 ID")).toBeNull();
    expect(api.mock.calls.at(-1)?.[0]).toContain("refresh=false");
  } finally {
    vi.unstubAllGlobals();
    localStorage.clear();
  }
});

it("换模型重跑提交原财报和指定 ID，启动失败保留原报告，可立即重试", async () => {
  sessionStorage.setItem("valuation-last", JSON.stringify(fixture));
  const api = workspaceApi(() => [defaultModel, { modelId: "exact", displayName: "Exact" }]);
  try {
    render(<MemoryRouter><Valuation /></MemoryRouter>);
    await screen.findByRole("option", { name: "Exact" });
    fireEvent.change(screen.getByLabelText("模型版本"), { target: { value: "exact" } });
    const retry = screen.getByRole("button", { name: /同一财报/ }) as HTMLButtonElement;
    fireEvent.click(retry);
    await screen.findByText("任务启动失败");
    expect(JSON.parse(String(api.mock.calls.at(-1)?.[1]?.body))).toEqual({
      security: fixture.snapshot.security, backend: "codex", modelId: "exact", snapshot: fixture.snapshot,
    });
    expect(retry.disabled).toBe(false);
    expect(screen.getByText(/基准情景 ·/)).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem("valuation-last")!)).toEqual(fixture);
  } finally {
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  }
});

it("之前使用的 CLI 未安装时，不会自动切换到另一个账户执行", async () => {
  localStorage.setItem("valuation-backend", "claude");
  sessionStorage.setItem("valuation-last", JSON.stringify(fixture));
  const api = workspaceApi(() => [defaultModel], [codex, { ...claude, installed: false }]);
  try {
    render(<MemoryRouter><Valuation /></MemoryRouter>);
    await screen.findByText(/上次使用的 CLI 当前不可用/);
    expect(api.mock.calls.some(([url]) => url.includes("/models?"))).toBe(false);
    expect((screen.getByRole("button", { name: "开始估值" }) as HTMLButtonElement).disabled).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  }
});

it("断线后按任务 ID 恢复，不重复提交，和上一份报告自动对比", async () => {
  sessionStorage.setItem("valuation-job", JSON.stringify({ id: "resume", security: fixture.snapshot.security, backend: "codex" }));
  sessionStorage.setItem("valuation-last", JSON.stringify(fixture));
  const next = { ...fixture, backend: "claude", createdAt: "2026-12-29T00:00:00Z" };
  let reads = 0;
  const api = vi.fn(async (url: string, _init?: RequestInit) => {
    if (!url.endsWith("/jobs/resume")) return service({})(url);
    reads++;
    if (reads === 2) throw new Error("offline");
    return { ok: true, json: async () => reads === 1 ? { state: "analyzing" } : { state: "completed", report: next } };
  });
  vi.stubGlobal("fetch", api);
  vi.stubGlobal("EventSource", FakeEventSource);
  try {
    render(<MemoryRouter><Valuation /></MemoryRouter>);
    await waitFor(() => expect(FakeEventSource.last?.url).toContain("/jobs/resume/events"));
    act(() => FakeEventSource.last!.onerror?.());
    fireEvent.click(screen.getByRole("button", { name: "恢复任务进度" }));
    await screen.findByText(/暂时无法读取任务/);
    expect(sessionStorage.getItem("valuation-job")).toContain("resume");
    fireEvent.click(screen.getByRole("button", { name: "恢复任务进度" }));
    await screen.findByText("两份报告使用同一财务快照");
    expect(reads).toBe(3);
    expect(api.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
    expect(sessionStorage.getItem("valuation-job")).toBeNull();
    expect(JSON.parse(sessionStorage.getItem("valuation-last")!)).toEqual(next);
  } finally {
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});
