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

export interface ClientGpsLocation {
  lat: number;
  lng: number;
  accuracy: number | null;
}

export async function collectClientGpsLocation(
  timeoutMs = 5000
): Promise<ClientGpsLocation | null> {
  if (
    typeof window === "undefined" ||
    typeof navigator === "undefined" ||
    !("geolocation" in navigator)
  ) {
    return null;
  }

  return new Promise<ClientGpsLocation | null>((resolve) => {
    let settled = false;
    const finish = (value: ClientGpsLocation | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };

    // Guard tambahan karena sebagian browser tidak memicu error callback
    // selama popup izin lokasi masih menggantung
    const timer = window.setTimeout(() => finish(null), timeoutMs + 500);

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            finish(null);
            return;
          }
          finish({
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            accuracy: Number.isFinite(pos.coords.accuracy)
              ? Math.round(pos.coords.accuracy)
              : null,
          });
        },
        () => finish(null),
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: 60_000,
        }
      );
    } catch {
      finish(null);
    }
  });
}

export async function recordActivityEvent(
  event: ActivityEventType,
  meta?: Record<string, string | number | boolean | null>,
  {
    keepalive = false,
    captureGps = false,
    gps: preCapturedGps,
  }: {
    keepalive?: boolean;
    captureGps?: boolean;
    gps?: ClientGpsLocation | null;
  } = {}
): Promise<void> {
  try {
    const [deviceHints, gps] = await Promise.all([
      collectClientDeviceHints(),
      preCapturedGps !== undefined
        ? Promise.resolve(preCapturedGps)
        : captureGps
          ? collectClientGpsLocation(5000)
          : Promise.resolve(null),
    ]);
    await fetch("/api/logs/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event,
        meta: meta ?? null,
        deviceHints,
        gps,
      }),
      keepalive,
    });
  } catch {
    // Pencatatan log tidak boleh memblokir alur login / logout / submit utama
  }
}
