"use client";

export type BrowserNotifPermission =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

export interface BrowserNotificationAction {
  action: string;
  title: string;
  type?: "button" | "text";
  placeholder?: string;
}

export interface ShowBrowserNotificationOptions {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  requireInteraction?: boolean;
  vibrate?: number[];
  actions?: BrowserNotificationAction[];
  data?: Record<string, unknown>;
}

export interface ShowBrowserNotificationResult {
  ok: boolean;
  via?: "sw" | "window";
  reason?: string;
}

const DEFAULT_ICON = "/logo-mayora-home.png";
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null =
  null;

export function getBrowserNotificationPermission(): BrowserNotifPermission {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

export function registerNotificationSW(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(async (reg) => {
        try {
          // Minta browser mengecek versi terbaru sw.js saat ada pembaruan
          void reg.update().catch(() => {});
          await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((resolve) => window.setTimeout(resolve, 2000)),
          ]);
        } catch {
          // Gunakan registrasi yang sudah tersedia
        }
        return reg;
      })
      .catch(() => {
        swRegistrationPromise = null;
        return null;
      });
  }
  return swRegistrationPromise;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotifPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  try {
    void registerNotificationSW();
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function showBrowserNotification(
  options: ShowBrowserNotificationOptions
): Promise<ShowBrowserNotificationResult> {
  const perm = getBrowserNotificationPermission();
  if (perm === "unsupported") {
    return {
      ok: false,
      reason: "Browser ini tidak mendukung notifikasi web.",
    };
  }
  if (perm !== "granted") {
    return {
      ok: false,
      reason:
        perm === "denied"
          ? "Izin notifikasi diblokir di pengaturan browser."
          : "Izin notifikasi belum diaktifkan.",
    };
  }

  const targetUrl =
    options.url ??
    (typeof window !== "undefined" ? window.location.pathname : "/");

  let swError: string | null = null;

  // Utamakan Service Worker showNotification (wajib untuk tombol inline reply, Android Chrome & Windows Action Center)
  try {
    const reg = await registerNotificationSW();
    if (reg && typeof reg.showNotification === "function") {
      // CATATAN SPEC WEB: JANGAN set `silent: true` bersamaan dengan `vibrate` atau `renotify: true`
      // karena akan melempar TypeError di Chrome/Edge/Android.
      const notifOptions: NotificationOptions & {
        renotify?: boolean;
        vibrate?: number[];
        actions?: BrowserNotificationAction[];
      } = {
        body: options.body,
        icon: DEFAULT_ICON,
        badge: DEFAULT_ICON,
        tag: options.tag,
        renotify: Boolean(options.tag),
        requireInteraction: Boolean(options.requireInteraction),
        silent: false,
        data: { ...(options.data ?? {}), url: targetUrl },
        ...(options.vibrate ? { vibrate: options.vibrate } : {}),
        ...(options.actions && options.actions.length > 0
          ? { actions: options.actions }
          : {}),
      };
      await reg.showNotification(options.title, notifOptions);
      return { ok: true, via: "sw" };
    }
  } catch (err) {
    swError = err instanceof Error ? err.message : String(err);
  }

  // Fallback desktop jika SW belum tersedia (tanpa actions karena Window Notification API tidak mendukung actions)
  try {
    const notif = new Notification(options.title, {
      body: options.body,
      icon: DEFAULT_ICON,
      tag: options.tag,
      requireInteraction: Boolean(options.requireInteraction),
      silent: false,
    });
    notif.onclick = () => {
      try {
        window.focus();
        if (targetUrl && window.location.pathname !== targetUrl) {
          window.location.href = targetUrl;
        }
      } catch {
        // Abaikan error navigasi
      }
      notif.close();
    };
    return { ok: true, via: "window" };
  } catch (err) {
    const winError = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      reason: swError ? `${swError} (${winError})` : winError,
    };
  }
}

export async function closeBrowserNotificationByTag(tag: string): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg =
      (await swRegistrationPromise) ??
      (await navigator.serviceWorker.getRegistration("/"));
    if (!reg || typeof reg.getNotifications !== "function") return;
    const list = await reg.getNotifications({ tag });
    for (const item of list) {
      item.close();
    }
  } catch {
    // Abaikan error menutup notifikasi
  }
}
