import { afterEach, describe, expect, it } from "vitest";
import { markWindowSurface } from "./windowSurface";

describe("window surface metadata", () => {
  afterEach(() => {
    delete document.documentElement.dataset.windowKind;
    delete document.documentElement.dataset.nativeWindow;
  });

  it("marks a native reminder surface", () => {
    markWindowSurface("reminder", true);
    expect(document.documentElement.dataset.windowKind).toBe("reminder");
    expect(document.documentElement.dataset.nativeWindow).toBe("true");
  });

  it("keeps browser previews on the CSS rounded-corner fallback", () => {
    document.documentElement.dataset.nativeWindow = "true";
    markWindowSurface("main", false);
    expect(document.documentElement.dataset.windowKind).toBe("main");
    expect(document.documentElement.dataset.nativeWindow).toBeUndefined();
  });
});
