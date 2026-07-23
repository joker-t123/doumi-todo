export type WindowSurfaceKind = "main" | "reminder";

export function markWindowSurface(kind: WindowSurfaceKind, native: boolean): void {
  document.documentElement.dataset.windowKind = kind;
  if (native) {
    document.documentElement.dataset.nativeWindow = "true";
  } else {
    delete document.documentElement.dataset.nativeWindow;
  }
}

export async function resolveWindowSurface(): Promise<WindowSurfaceKind> {
  let kind: WindowSurfaceKind =
    new URLSearchParams(window.location.search).get("window") === "reminder" ? "reminder" : "main";
  const native = Boolean(window.__TAURI_INTERNALS__);

  if (native) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    kind = getCurrentWindow().label === "reminder" ? "reminder" : "main";
  }

  markWindowSurface(kind, native);
  return kind;
}
