"use client";

export type BrowserNotifPermission =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

export interface ShowBrowserNotificationOptions {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  requireInteraction?: boolean;
  vibrate?: number[];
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
          await navigator.serviceWorker.ready;
        } catch {
          // Tetap kembalikan registrasi yang ada
        }
        return reg;
      })
      .catch(() => null);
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
): Promise<boolean> {
  if (getBrowserNotificationPermission() !== "granted") {
    return false;
  }

  const targetUrl =
    options.url ??
    (typeof window !== "undefined" ? window.location.pathname : "/");

  // Utamakan Service Worker showNotification (WAJIB untuk Chrome Android & stabil di Windows Action Center)
  try {
    const reg = await registerNotificationSW();
    if (reg && typeof reg.showNotification === "function") {
      const notifOptions: NotificationOptions & {
        renotify?: boolean;
        vibrate?: number[];
      } = {
        body: options.body,
        icon: DEFAULT_ICON,
        badge: DEFAULT_ICON,
        tag: options.tag,
        renotify: Boolean(options.tag),
        requireInteraction: Boolean(options.requireInteraction),
        silent: true, // Suara sudah ditangani callSounds agar tidak double-beep
        data: { url: targetUrl },
        ...(options.vibrate ? { vibrate: options.vibrate } : {}),
      };
      await reg.showNotification(options.title, notifOptions);
      return true;
    }
  } catch {
    // Lanjut fallback ke new Notification() untuk desktop
  }

  try {
    const notif = new Notification(options.title, {
      body: options.body,
      icon: DEFAULT_ICON,
      tag: options.tag,
      requireInteraction: Boolean(options.requireInteraction),
      silent: true,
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
    return true;
  } catch {
    return false;
  }
}

export async function closeBrowserNotificationByTag(tag: string): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await swRegistrationPromise;
    if (!reg || typeof reg.getNotifications !== "function") return;
    const list = await reg.getNotifications({ tag });
    for (const item of list) {
      item.close();
    }
  } catch {
    // Abaikan error menutup notifikasi
  }
}
