import { rawSave, readBackup } from "./state";

/**
 * Last-resort error page. A thrown exception in a game callback would otherwise
 * freeze the screen with no way out; this offers export of the save and a reload.
 * The page is shown once; later errors only append to the detail box.
 */
let shown: HTMLElement | null = null;

function describe(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}\n${(e.stack ?? "").split("\n").slice(1, 6).join("\n")}`;
  return String(e);
}

function exportRaw(): void {
  const text = rawSave() ?? readBackup() ?? "";
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `mouse-hero-save-${Date.now()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function showCrash(e: unknown): void {
  const detail = describe(e);
  if (shown) {
    const pre = shown.querySelector("pre");
    if (pre && pre.textContent!.length < 4000) pre.textContent += `\n\n${detail}`;
    return;
  }
  const wrap = document.createElement("div");
  wrap.className = "crash";
  wrap.setAttribute("role", "alertdialog");
  const card = document.createElement("div");
  card.className = "card";
  const h = document.createElement("h2");
  h.textContent = "计划出了点故障";
  const p = document.createElement("p");
  p.textContent = "页面遇到一个没处理的错误，可能已经停住。最近一次自动存档还在；可以先导出存档，再重新加载。";
  const pre = document.createElement("pre");
  pre.textContent = detail;
  const row = document.createElement("div");
  row.className = "row";
  const mk = (label: string, cls: string, fn: () => void) => {
    const b = document.createElement("button");
    b.className = `btn small ${cls}`;
    b.textContent = label;
    b.addEventListener("click", fn);
    row.append(b);
  };
  mk("重新加载", "", () => window.location.reload());
  mk("导出存档", "ghost", exportRaw);
  mk("先不管，继续", "ghost", () => {
    wrap.remove();
    shown = null;
  });
  card.append(h, p, pre, row);
  wrap.append(card);
  document.body.append(wrap);
  shown = wrap;
}

/** Benign browser noise that must not take over the screen. */
function ignorable(msg: string): boolean {
  return /ResizeObserver loop|Script error\.?$|AbortError|play\(\) request was interrupted/i.test(msg);
}

export function installCrashGuard(): void {
  window.addEventListener("error", (ev) => {
    const msg = ev.message ?? "";
    if (ignorable(msg)) return;
    // Resource load failures (img/script tags) arrive here without an error object.
    if (!ev.error && !msg) return;
    showCrash(ev.error ?? msg);
  });
  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev.reason;
    const msg = r instanceof Error ? r.message : String(r);
    if (ignorable(msg)) return;
    showCrash(r);
  });
  const w = window as Window & { __mhCrash?: (m: string) => void };
  if (new URLSearchParams(window.location.search).has("debug")) w.__mhCrash = (m: string) => showCrash(new Error(m));
}
