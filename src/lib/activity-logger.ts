"use client";

import type { ClientDeviceHints } from "@/lib/device-info";

interface UADataBrand {
  brand: string;
  version: string;
}

interface NavigatorUAData {
  mobile?: boolean;
  platform?: string;
  getHighEntropyValues?: (
    hints: string[]
  ) => Promise<{
    model?: string;
    platform?: string;
    platformVersion?: string;
    mobile?: boolean;
    fullVersionList?: UADataBrand[];
  }>;
}

export type ActivityEventType =
  | "USER_LOGIN"
  | "USER_LOGOUT"
  | "USER_LOGOUT_TIMEOUT"
  | "SUBMIT_TRX";

export async function collectClientDeviceHints(): Promise<ClientDeviceHints> {
  const hints: ClientDeviceHints = {};
  if (typeof window === "undefined") return hints;

  try {
    hints.screen = `${window.screen.width}x${window.screen.height}`;
    if (
      typeof window.devicePixelRatio === "number" &&
      Number.isFinite(window.devicePixelRatio) &&
      window.devicePixelRatio > 0
    ) {
      hints.dpr = Math.round(window.devicePixelRatio * 100) / 100;
    }
  } catch {
    // Abaikan error membaca ukuran layar
  }

  const uaData = (navigator as Navigator & { userAgentData?: NavigatorUAData })
    .userAgentData;

  if (uaData?.getHighEntropyValues) {
    try {
      const high = await uaData.getHighEntropyValues([
        "model",
        "platform",
        "platformVersion",
        "mobile",
        "fullVersionList",
      ]);
      if (high.model) hints.model = high.model;
      if (high.platform) hints.platform = high.platform;
      if (high.platformVersion) hints.platformVersion = high.platformVersion;
      if (typeof high.mobile === "boolean") hints.mobile = high.mobile;

      const list = high.fullVersionList ?? [];
      const edge = list.find((b) => /Microsoft Edge/i.test(b.brand));
      const opera = list.find((b) => /Opera/i.test(b.brand));
      const chrome = list.find((b) => /Google Chrome/i.test(b.brand));
      const chosen = edge ?? opera ?? chrome;
      if (chosen) {
        hints.browser = chosen.brand.replace(/^Google\s+/i, "");
        hints.browserVersion = chosen.version;
      }
    } catch {
      // Browser tidak mengizinkan high-entropy hints
    }
  }

  return hints;
}

export async function recordActivityEvent(
  event: ActivityEventType,
  meta?: Record<string, string | number | boolean | null>,
  { keepalive = false }: { keepalive?: boolean } = {}
): Promise<void> {
  try {
    const deviceHints = await collectClientDeviceHints();
    await fetch("/api/logs/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, meta: meta ?? null, deviceHints }),
      keepalive,
    });
  } catch {
    // Pencatatan log tidak boleh memblokir alur login / logout / submit utama
  }
}
