// @vitest-environment jsdom
import "../setupTests.js";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload } from "@home-atlas/shared";
import { useAtlasData } from "../hooks/useAtlasData.js";

function makePayload(title: string): BootstrapPayload {
  return {
    manifest: {
      version: 1,
      title,
      defaultLayerId: "street",
      homeEntityId: "house-14",
      zoomTransitions: { peelStartScale: 2.8, peelFullScale: 4.2 },
      layers: ["layers/street.json"],
      collections: []
    },
    layers: [
      {
        id: "street",
        label: "Street",
        kind: "base",
        levelGroup: "exterior",
        dimensions: { width: 800, height: 600 },
        asset: "assets/street-satellite.svg"
      }
    ],
    entities: {},
    capabilities: { writable: true, haConnected: false },
    warnings: []
  };
}

describe("useAtlasData", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("silently reloads on SSE change when form is clean, and sets externalUpdatePending when dirty", async () => {
    let callCount = 0;
    const fetchMock = vi.fn(async () => {
      callCount += 1;
      return new Response(JSON.stringify(makePayload(`Title v${callCount}`)), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const listeners = new Map<string, (e: MessageEvent) => void>();
    class MockEventSource {
      addEventListener(type: string, cb: (e: MessageEvent) => void) {
        listeners.set(type, cb);
      }
      close() {}
    }
    vi.stubGlobal("EventSource", MockEventSource);

    const { result, rerender } = renderHook(
      ({ isDirty }: { isDirty: boolean }) => useAtlasData({ isFormDirty: isDirty }),
      { initialProps: { isDirty: false } }
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.bootstrap?.manifest.title).toBe("Title v1");
    expect(result.current.dataVersion).toBe(1);
    expect(result.current.externalUpdatePending).toBe(false);

    // Clean form -> silent refresh
    await act(async () => {
      listeners.get("change")?.(
        new MessageEvent("change", {
          data: JSON.stringify({ at: "2026-12-19T12:01:00Z", path: "manifest.json" })
        })
      );
    });

    await waitFor(() => {
      expect(result.current.bootstrap?.manifest.title).toBe("Title v2");
    });
    expect(result.current.dataVersion).toBe(2);
    expect(result.current.externalUpdatePending).toBe(false);

    // Dirty form -> flags externalUpdatePending without overwriting
    rerender({ isDirty: true });
    await act(async () => {
      listeners.get("change")?.(
        new MessageEvent("change", {
          data: JSON.stringify({ at: "2026-12-19T12:02:00Z", path: "manifest.json" })
        })
      );
    });

    expect(result.current.externalUpdatePending).toBe(true);
    expect(result.current.bootstrap?.manifest.title).toBe("Title v2");
    expect(result.current.dataVersion).toBe(2);

    // Manual reload applies update and clears pending flag
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.bootstrap?.manifest.title).toBe("Title v3");
    expect(result.current.dataVersion).toBe(3);
    expect(result.current.externalUpdatePending).toBe(false);
  });
});
