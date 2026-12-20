// Service Worker ringan untuk notifikasi native OS (Windows Chrome/Edge, Android Chrome, iOS Home Screen PWA)
// Mendukung tombol balas langsung (inline reply), buka chat, dan terima/tolak panggilan masuk.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

async function focusOrOpenUrl(targetUrl) {
  const clientList = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  for (const client of clientList) {
    if ("focus" in client) {
      try {
        await client.focus();
      } catch {
        // Lanjut coba navigate
      }
      if ("navigate" in client && targetUrl) {
        try {
          const currentPath = new URL(client.url).pathname;
          if (currentPath !== targetUrl) {
            await client.navigate(targetUrl);
          }
        } catch {
          // Abaikan error navigate
        }
      }
      return client;
    }
  }
  if (self.clients.openWindow) {
    return self.clients.openWindow(targetUrl || "/");
  }
  return null;
}

async function notifyOpenClients(message) {
  const clientList = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  for (const client of clientList) {
    try {
      client.postMessage(message);
    } catch {
      // Abaikan client yang tidak merespons
    }
  }
  return clientList.length;
}

self.addEventListener("notificationclick", (event) => {
  const notification = event.notification;
  const data = notification.data || {};
  const action = event.action || "";
  const targetUrl = data.url || "/";

  notification.close();

  // 1. Balas langsung dari banner notifikasi tanpa membuka web
  if (action === "reply") {
    const replyText = typeof event.reply === "string" ? event.reply.trim() : "";

    // Jika browser tidak mendukung input teks inline (reply kosong), arahkan ke halaman chat
    if (!replyText) {
      event.waitUntil(focusOrOpenUrl(targetUrl));
      return;
    }

    if (data.isTest) {
      event.waitUntil(
        self.registration.showNotification("Tes Balasan Berhasil", {
          body: `Balasan terkirim tanpa membuka web: "${replyText}"`,
          icon: "/logo-mayora-home.png",
          tag: notification.tag || "test-reply-ok",
          silent: true,
        })
      );
      return;
    }

    event.waitUntil(
      (async () => {
        try {
          const res = await fetch("/api/chat/reply", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              roomType: data.roomType,
              recipientId: data.recipientId || null,
              replyToId: data.replyToId || null,
              body: replyText,
            }),
          });

          if (!res.ok) {
            let errText = "Sesi mungkin berakhir. Buka chat untuk membalas.";
            try {
              const errJson = await res.json();
              if (errJson && errJson.error) errText = errJson.error;
            } catch {
              // Gunakan pesan default
            }
            await self.registration.showNotification("Gagal Mengirim Balasan", {
              body: errText,
              icon: "/logo-mayora-home.png",
              tag: `${notification.tag || "chat-reply"}-err`,
              silent: true,
              data: { url: targetUrl },
            });
            return;
          }

          await self.registration.showNotification(
            `Terkirim ke ${data.targetName || "Chat"}`,
            {
              body: replyText,
              icon: "/logo-mayora-home.png",
              tag: notification.tag || "chat-reply-ok",
              silent: true,
              data: { url: targetUrl },
            }
          );
        } catch {
          await self.registration.showNotification("Gagal Mengirim Balasan", {
            body: "Koneksi bermasalah. Klik untuk membuka chat.",
            icon: "/logo-mayora-home.png",
            tag: `${notification.tag || "chat-reply"}-err`,
            silent: true,
            data: { url: targetUrl },
          });
        }
      })()
    );
    return;
  }

  // 2. Aksi cepat panggilan suara masuk (Terima / Tolak)
  if (action === "accept-call" || action === "reject-call") {
    event.waitUntil(
      (async () => {
        if (action === "accept-call") {
          await focusOrOpenUrl(targetUrl);
        }
        await notifyOpenClients({
          type: "CALL_ACTION",
          action,
          callId: data.callId || null,
        });
      })()
    );
    return;
  }

  // 3. Klik badan notifikasi atau tombol "Buka Chat"
  event.waitUntil(focusOrOpenUrl(targetUrl));
});
