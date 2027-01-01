import { useEffect, useRef, useState } from "react";
import type { Backend, ModelOption } from "../../features/valuation";
import { fetchModels } from "../../services/valuationApi";

export function preference(backend?: Backend): string {
  try {
    return localStorage.getItem(backend ? "valuation-model-" + backend : "valuation-backend") || "";
  } catch {
    return "";
  }
}

export function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式下仍可使用本次选择。 */
  }
}

type Catalog = {
  backend: Backend;
  items: ModelOption[];
  selection: string;
  error: string;
};

/** 切换 CLI 时立即隔离旧列表。手填 ID 只在本次选择期间有效。 */
export function useModelOptions(backend: Backend, enabled: boolean) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [manual, setManual] = useState("");
  const [reload, setReload] = useState(0);
  const refreshFor = useRef<Catalog | null>(null);
  const current = enabled && catalog?.backend === backend ? catalog : null;
  useEffect(() => {
    const prior = refreshFor.current?.backend === backend ? refreshFor.current : null;
    refreshFor.current = null;
    if (!prior) setManual("");
    setCatalog(null);
    if (!enabled) return;
    let active = true;
    fetchModels(backend, !!prior)
      .then((items) => {
        if (!active) return;
        const saved = prior?.selection || preference(backend);
        const selection = saved
          ? saved === "manual" || items.some((m) => m.modelId === saved)
            ? saved
            : ""
          : (items.find((m) => m.isDefault)?.modelId ?? items[0]?.modelId ?? "");
        setCatalog({ backend, items, selection, error: "" });
      })
      .catch((error) => {
        if (active) setCatalog({ backend, items: [], selection: "", error: error.message });
      });
    return () => {
      active = false;
    };
  }, [backend, enabled, reload]);

  const model = current?.selection ?? "";
  const requested = model === "manual" ? manual.trim() : model;
  const modelId =
    requested.length <= 200 && !Array.from(requested).some((c) => c.charCodeAt(0) < 32) ? requested : "";
  return {
    models: current?.items ?? [],
    loading: enabled && !current,
    error: current?.error ?? "",
    model,
    modelId,
    manual,
    setManual,
    select(value: string) {
      if (!current) return;
      setCatalog({ ...current, selection: value });
      if (value !== "manual") remember("valuation-model-" + backend, value);
    },
    refresh() {
      refreshFor.current = current;
      setReload((n) => n + 1);
    },
  };
}
