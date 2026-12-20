"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Loader2,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Volume2,
  Wifi,
} from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  closeBrowserNotificationByTag,
  getBrowserNotificationPermission,
  registerNotificationSW,
  requestBrowserNotificationPermission,
  showBrowserNotification,
  type BrowserNotifPermission,
} from "@/lib/browser-notifications";
import { callSounds } from "@/lib/call-sounds";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type {
  CallMeta,
  CallOutcome,
  ChatContact,
  ChatMessage,
  Json,
  Profile,
  UserRole,
} from "@/types/database";

export type CallState =
  | "idle"
  | "calling"
  | "incoming"
  | "connecting"
  | "reconnecting"
  | "connected";

export type CallQuality = "good" | "fair" | "poor" | "unknown";

export interface ActiveCallInfo {
  callId: string;
  peerId: string;
  peerName: string;
  peerRole: UserRole;
  direction: "outgoing" | "incoming";
}

interface IceConfigResponse {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
}

interface MessengerContextValue {
  currentUser: Profile;
  contacts: ChatContact[];
  contactsLoading: boolean;
  refreshContacts: () => Promise<void>;
  onlineUserIds: Set<string>;
  lastSeenByUser: Record<string, string>;
  unreadTotal: number;
  unreadBySender: Record<string, number>;
  groupUnread: number;
  markDirectRead: (peerId: string) => Promise<void>;
  markGroupRead: () => void;
  setActiveRoomKey: (roomKey: string | null) => void;
  soundEnabled: boolean;
  toggleSound: () => void;
  notifPermission: BrowserNotifPermission;
  requestNotifPermission: () => Promise<BrowserNotifPermission>;
  schemaMissing: boolean;
  setSchemaMissing: (missing: boolean) => void;
  registerMessageListener: (
    listener: (event: "INSERT" | "UPDATE" | "DELETE", msg: ChatMessage) => void
  ) => () => void;
  callState: CallState;
  activeCall: ActiveCallInfo | null;
  callDurationSec: number;
  isMuted: boolean;
  peerMuted: boolean;
  callQuality: CallQuality;
  callRttMs: number | null;
  turnConfigured: boolean | null;
  callNotice: string | null;
  clearCallNotice: () => void;
  startCall: (peer: ChatContact) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
}

const MessengerContext = createContext<MessengerContextValue | null>(null);

const CALL_RING_TIMEOUT_MS = 35_000;
const ICE_DISCONNECT_RESTART_MS = 3_000;
const MAX_ICE_RESTART_ATTEMPTS = 3;

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export function getGroupSeenStorageKey(userId: string) {
  return `mayora_chat_group_seen_${userId}`;
}

export function isMissingChatTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  const msg = (err.message ?? "").toLowerCase();
  return msg.includes("chat_messages") && (msg.includes("does not exist") || msg.includes("not found"));
}

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

async function waitForSubscribed(
  channel: RealtimeChannel,
  timeoutMs = 5000
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") finish(true);
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        finish(false);
      }
    });
  });
}

export function MessengerProvider({
  profile,
  children,
}: {
  profile: Profile;
  children: React.ReactNode;
}) {
  const supabaseRef = useRef(createClient());

  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(() => new Set());
  const [lastSeenByUser, setLastSeenByUser] = useState<Record<string, string>>({});
  const [unreadBySender, setUnreadBySender] = useState<Record<string, number>>({});
  const [groupUnread, setGroupUnread] = useState(0);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [notifPermission, setNotifPermission] =
    useState<BrowserNotifPermission>("default");

  // Call state
  const [callState, setCallState] = useState<CallState>("idle");
  const [activeCall, setActiveCall] = useState<ActiveCallInfo | null>(null);
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [peerMuted, setPeerMuted] = useState(false);
  const [callQuality, setCallQuality] = useState<CallQuality>("unknown");
  const [callRttMs, setCallRttMs] = useState<number | null>(null);
  const [turnConfigured, setTurnConfigured] = useState<boolean | null>(null);
  const [callNotice, setCallNotice] = useState<string | null>(null);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);

  // Refs for WebRTC lifecycle (avoid stale closures)
  const callStateRef = useRef<CallState>("idle");
  const activeCallRef = useRef<ActiveCallInfo | null>(null);
  const activeRoomRef = useRef<RealtimeChannel | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const iceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const ringTimerRef = useRef<number | null>(null);
  const disconnectTimerRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const statsTimerRef = useRef<number | null>(null);
  const restartAttemptsRef = useRef(0);
  const connectedAtRef = useRef<number | null>(null);
  const activePeerSeenRef = useRef<string | null>(null);
  const activeRoomKeyRef = useRef<string | null>(null);
  const contactsRef = useRef<ChatContact[]>([]);
  const messageListenersRef = useRef<
    Set<(event: "INSERT" | "UPDATE" | "DELETE", msg: ChatMessage) => void>
  >(new Set());

  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  const setActiveRoomKey = useCallback((roomKey: string | null) => {
    activeRoomKeyRef.current = roomKey;
    activePeerSeenRef.current =
      roomKey && roomKey !== "group" ? roomKey : null;
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      callSounds.setEnabled(next);
      if (next) {
        callSounds.playMessageChime();
      }
      return next;
    });
  }, []);

  const showTransientNotice = useCallback((msg: string) => {
    setCallNotice(msg);
    window.setTimeout(() => {
      setCallNotice((cur) => (cur === msg ? null : cur));
    }, 5000);
  }, []);

  const requestNotifPermission = useCallback(async () => {
    const result = await requestBrowserNotificationPermission();
    setNotifPermission(result);
    if (result === "granted") {
      const chatUrl = profile.role === "admin" ? "/admin/chat" : "/chat";
      const sent = await showBrowserNotification({
        title: "Notifikasi Chat & Telepon Aktif",
        body: "Pesan dan panggilan masuk akan muncul di notifikasi perangkat Anda.",
        tag: "notif-enabled-preview",
        url: chatUrl,
        vibrate: [120, 60, 120],
      });
      if (!sent.ok && sent.reason) {
        showTransientNotice(`Notifikasi gagal ditampilkan: ${sent.reason}`);
      } else {
        showTransientNotice(
          "Izin aktif! Jika banner belum muncul, cek pengaturan notifikasi Windows/HP untuk browser ini."
        );
      }
    } else if (result === "denied") {
      showTransientNotice(
        "Izin notifikasi diblokir. Aktifkan lewat ikon pengaturan di samping URL browser."
      );
    }
    return result;
  }, [profile.role, showTransientNotice]);

  const syncCallState = useCallback((next: CallState) => {
    callStateRef.current = next;
    setCallState(next);
  }, []);

  const syncActiveCall = useCallback((next: ActiveCallInfo | null) => {
    activeCallRef.current = next;
    setActiveCall(next);
  }, []);

  const clearCallNotice = useCallback(() => setCallNotice(null), []);

  const registerMessageListener = useCallback(
    (
      listener: (event: "INSERT" | "UPDATE" | "DELETE", msg: ChatMessage) => void
    ) => {
      messageListenersRef.current.add(listener);
      return () => {
        messageListenersRef.current.delete(listener);
      };
    },
    []
  );

  // Load contacts list (active users via secure API route)
  const refreshContacts = useCallback(async () => {
    try {
      const res = await fetch("/api/chat/contacts", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { contacts?: ChatContact[] };
      if (Array.isArray(json.contacts)) {
        setContacts(json.contacts);
        setLastSeenByUser((prev) => {
          const next = { ...prev };
          for (const c of json.contacts ?? []) {
            if (!c.last_seen_at) continue;
            const existingMs = next[c.id] ? new Date(next[c.id]).getTime() : 0;
            const incomingMs = new Date(c.last_seen_at).getTime();
            if (!Number.isNaN(incomingMs) && incomingMs > existingMs) {
              next[c.id] = c.last_seen_at;
            }
          }
          return next;
        });
      }
    } finally {
      setContactsLoading(false);
    }
  }, []);

  // Load unread counters from Supabase
  const refreshUnreadCounts = useCallback(async () => {
    const supabase = supabaseRef.current;

    let groupSeenIso: string | null = null;
    try {
      const stored = window.localStorage.getItem(
        getGroupSeenStorageKey(profile.id)
      );
      if (stored && !Number.isNaN(new Date(stored).getTime())) {
        groupSeenIso = stored;
      } else {
        groupSeenIso = new Date().toISOString();
        window.localStorage.setItem(
          getGroupSeenStorageKey(profile.id),
          groupSeenIso
        );
      }
    } catch {
      groupSeenIso = null;
    }

    const [directRes, groupRes] = await Promise.all([
      supabase
        .from("chat_messages")
        .select("sender_id")
        .eq("room_type", "direct")
        .eq("recipient_id", profile.id)
        .eq("is_deleted", false)
        .is("read_at", null)
        .limit(500),
      groupSeenIso
        ? supabase
            .from("chat_messages")
            .select("id", { count: "exact", head: true })
            .eq("room_type", "group")
            .eq("is_deleted", false)
            .neq("sender_id", profile.id)
            .gt("created_at", groupSeenIso)
        : Promise.resolve({ count: 0, error: null }),
    ]);

    if (
      isMissingChatTableError(directRes.error) ||
      isMissingChatTableError(groupRes.error)
    ) {
      setSchemaMissing(true);
      return;
    }

    setSchemaMissing(false);
    const bySender: Record<string, number> = {};
    for (const row of directRes.data ?? []) {
      bySender[row.sender_id] = (bySender[row.sender_id] ?? 0) + 1;
    }
    setUnreadBySender(bySender);
    setGroupUnread(groupRes.count ?? 0);
  }, [profile.id]);

  const markDirectRead = useCallback(
    async (peerId: string) => {
      activePeerSeenRef.current = peerId;
      setUnreadBySender((prev) => {
        if (!prev[peerId]) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      const { error } = await supabaseRef.current.rpc(
        "mark_direct_messages_read",
        { p_peer_id: peerId }
      );
      if (isMissingChatTableError(error)) {
        setSchemaMissing(true);
      }
    },
    []
  );

  const markGroupRead = useCallback(() => {
    try {
      window.localStorage.setItem(
        getGroupSeenStorageKey(profile.id),
        new Date().toISOString()
      );
    } catch {
      // Abaikan error localStorage
    }
    setGroupUnread(0);
    // Catat ke chat_message_reads (diabaikan diam-diam jika migrasi 0012 belum dijalankan)
    void Promise.resolve(
      supabaseRef.current.rpc("mark_group_messages_read")
    ).catch(() => {});
  }, [profile.id]);

  const persistCallRecord = useCallback(
    async (
      call: ActiveCallInfo,
      outcome: CallOutcome,
      durationSec?: number
    ) => {
      // Hanya penelepon (caller) yang menulis riwayat agar tidak duplikat
      if (call.direction !== "outgoing") return;

      const meta: CallMeta = {
        call_id: call.callId,
        outcome,
        ...(typeof durationSec === "number" ? { duration_sec: durationSec } : {}),
      };

      const labelMap: Record<CallOutcome, string> = {
        completed: `Panggilan suara selesai (${formatDuration(durationSec ?? 0)})`,
        missed: "Panggilan suara tidak terjawab",
        cancelled: "Panggilan dibatalkan",
        rejected: "Panggilan suara ditolak",
        busy: "Penerima sedang dalam panggilan lain",
        failed: "Panggilan suara gagal tersambung",
      };

      await supabaseRef.current.from("chat_messages").insert({
        room_type: "direct",
        sender_id: profile.id,
        recipient_id: call.peerId,
        message_type: "call",
        body: labelMap[outcome],
        call_meta: meta as unknown as Json,
      });
    },
    [profile.id]
  );

  const clearCallTimers = useCallback(() => {
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (disconnectTimerRef.current !== null) {
      window.clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    if (statsTimerRef.current !== null) {
      window.clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
  }, []);

  const cleanupCallResources = useCallback(() => {
    callSounds.stop();
    clearCallTimers();

    if (activeCallRef.current?.callId) {
      void closeBrowserNotificationByTag(`call-${activeCallRef.current.callId}`);
    }

    if (pcRef.current) {
      try {
        pcRef.current.ontrack = null;
        pcRef.current.onicecandidate = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // Abaikan error close
      }
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }

    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }

    if (activeRoomRef.current) {
      void supabaseRef.current.removeChannel(activeRoomRef.current);
      activeRoomRef.current = null;
    }

    iceQueueRef.current = [];
    restartAttemptsRef.current = 0;
    connectedAtRef.current = null;
    setCallDurationSec(0);
    setIsMuted(false);
    setPeerMuted(false);
    setCallQuality("unknown");
    setCallRttMs(null);
    setNeedsAudioUnlock(false);
    syncActiveCall(null);
    syncCallState("idle");
  }, [clearCallTimers, syncActiveCall, syncCallState]);

  const fetchIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    try {
      const res = await fetch("/api/chat/ice-servers", { cache: "no-store" });
      if (!res.ok) return FALLBACK_ICE_SERVERS;
      const json = (await res.json()) as IceConfigResponse;
      setTurnConfigured(Boolean(json.turnConfigured));
      return Array.isArray(json.iceServers) && json.iceServers.length > 0
        ? json.iceServers
        : FALLBACK_ICE_SERVERS;
    } catch {
      return FALLBACK_ICE_SERVERS;
    }
  }, []);

  const requestMicrophone = useCallback(async (): Promise<MediaStream | null> => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      showTransientNotice(
        "Browser ini tidak mendukung panggilan suara (mikrofon)."
      );
      return null;
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
    } catch {
      showTransientNotice(
        "Akses mikrofon ditolak. Izinkan mikrofon di browser untuk menelepon."
      );
      return null;
    }
  }, [showTransientNotice]);

  const startCallStatsAndTimer = useCallback(() => {
    if (!connectedAtRef.current) {
      connectedAtRef.current = Date.now();
    }

    if (durationTimerRef.current === null) {
      durationTimerRef.current = window.setInterval(() => {
        if (!connectedAtRef.current) return;
        setCallDurationSec(
          Math.max(0, Math.floor((Date.now() - connectedAtRef.current) / 1000))
        );
      }, 1000);
    }

    if (statsTimerRef.current === null) {
      statsTimerRef.current = window.setInterval(() => {
        const pc = pcRef.current;
        if (!pc) return;
        void pc
          .getStats()
          .then((stats) => {
            let rttMs: number | null = null;
            stats.forEach((report) => {
              if (
                report.type === "candidate-pair" &&
                report.state === "succeeded" &&
                typeof report.currentRoundTripTime === "number"
              ) {
                rttMs = Math.round(report.currentRoundTripTime * 1000);
              }
            });
            if (rttMs !== null) {
              setCallRttMs(rttMs);
              setCallQuality(
                rttMs < 150 ? "good" : rttMs <= 350 ? "fair" : "poor"
              );
            }
          })
          .catch(() => {});
      }, 3000);
    }
  }, []);

  const flushIceQueue = useCallback(async (pc: RTCPeerConnection) => {
    const queued = [...iceQueueRef.current];
    iceQueueRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Abaikan kandidat ICE usang saat renegotiation
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    async (
      call: ActiveCallInfo,
      room: RealtimeChannel,
      stream: MediaStream
    ): Promise<RTCPeerConnection> => {
      const iceServers = await fetchIceServers();
      const pc = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 4,
      });

      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        void room.send({
          type: "broadcast",
          event: "ice-candidate",
          payload: {
            senderId: profile.id,
            candidate: event.candidate.toJSON(),
          },
        });
      };

      pc.ontrack = (event) => {
        const audio = remoteAudioRef.current;
        if (!audio) return;
        const [remoteStream] = event.streams;
        if (remoteStream) {
          audio.srcObject = remoteStream;
          void audio.play().catch(() => {
            // Safari iOS kadang memerlukan klik manual untuk audio autoplay
            setNeedsAudioUnlock(true);
          });
        }
      };

      const triggerIceRestart = async () => {
        if (call.direction !== "outgoing") return;
        if (!pcRef.current || pcRef.current !== pc) return;
        if (restartAttemptsRef.current >= MAX_ICE_RESTART_ATTEMPTS) {
          await persistCallRecord(
            call,
            connectedAtRef.current ? "completed" : "failed",
            connectedAtRef.current
              ? Math.floor((Date.now() - connectedAtRef.current) / 1000)
              : undefined
          );
          showTransientNotice("Koneksi telepon terputus karena jaringan tidak stabil.");
          cleanupCallResources();
          return;
        }
        restartAttemptsRef.current += 1;
        syncCallState("reconnecting");
        try {
          const offer = await pc.createOffer({ iceRestart: true });
          await pc.setLocalDescription(offer);
          await room.send({
            type: "broadcast",
            event: "offer",
            payload: { senderId: profile.id, sdp: offer },
          });
        } catch {
          // Tunggu retry berikutnya
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === "connected" || state === "completed") {
          if (disconnectTimerRef.current !== null) {
            window.clearTimeout(disconnectTimerRef.current);
            disconnectTimerRef.current = null;
          }
          restartAttemptsRef.current = 0;
          callSounds.stop();
          syncCallState("connected");
          startCallStatsAndTimer();
        } else if (state === "disconnected") {
          syncCallState("reconnecting");
          if (disconnectTimerRef.current === null) {
            disconnectTimerRef.current = window.setTimeout(() => {
              disconnectTimerRef.current = null;
              void triggerIceRestart();
            }, ICE_DISCONNECT_RESTART_MS);
          }
        } else if (state === "failed") {
          if (disconnectTimerRef.current !== null) {
            window.clearTimeout(disconnectTimerRef.current);
            disconnectTimerRef.current = null;
          }
          void triggerIceRestart();
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [
      cleanupCallResources,
      fetchIceServers,
      persistCallRecord,
      profile.id,
      showTransientNotice,
      startCallStatsAndTimer,
      syncCallState,
    ]
  );

  const attachRoomHandlers = useCallback(
    (call: ActiveCallInfo, room: RealtimeChannel) => {
      room
        .on("broadcast", { event: "call-ready" }, async ({ payload }) => {
          if (payload?.senderId === profile.id) return;
          if (call.direction !== "outgoing") return;
          const pc = pcRef.current;
          if (!pc) return;
          if (ringTimerRef.current !== null) {
            window.clearTimeout(ringTimerRef.current);
            ringTimerRef.current = null;
          }
          callSounds.stop();
          syncCallState("connecting");
          try {
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            await pc.setLocalDescription(offer);
            await room.send({
              type: "broadcast",
              event: "offer",
              payload: { senderId: profile.id, sdp: offer },
            });
          } catch {
            await persistCallRecord(call, "failed");
            showTransientNotice("Gagal memulai sambungan suara.");
            cleanupCallResources();
          }
        })
        .on("broadcast", { event: "offer" }, async ({ payload }) => {
          if (payload?.senderId === profile.id) return;
          const pc = pcRef.current;
          if (!pc || !payload?.sdp) return;
          try {
            await pc.setRemoteDescription(
              new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
            );
            await flushIceQueue(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await room.send({
              type: "broadcast",
              event: "answer",
              payload: { senderId: profile.id, sdp: answer },
            });
          } catch {
            showTransientNotice("Gagal menjawab negosiasi suara.");
          }
        })
        .on("broadcast", { event: "answer" }, async ({ payload }) => {
          if (payload?.senderId === profile.id) return;
          const pc = pcRef.current;
          if (!pc || !payload?.sdp) return;
          try {
            await pc.setRemoteDescription(
              new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit)
            );
            await flushIceQueue(pc);
          } catch {
            showTransientNotice("Gagal menyelesaikan negosiasi suara.");
          }
        })
        .on("broadcast", { event: "ice-candidate" }, async ({ payload }) => {
          if (payload?.senderId === profile.id) return;
          const candidate = payload?.candidate as RTCIceCandidateInit | undefined;
          if (!candidate) return;
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
              // Abaikan error kandidat ICE
            }
          } else {
            iceQueueRef.current.push(candidate);
          }
        })
        .on("broadcast", { event: "reject" }, async ({ payload }) => {
          if (payload?.senderId === profile.id) return;
          await persistCallRecord(call, "rejected");
          callSounds.playEndBeep();
          showTransientNotice(`${call.peerName} menolak panggilan.`);
          cleanupCallResources();
        })
        .on("broadcast", { event: "busy" }, async ({ payload }) => {
          if (payload?.senderId === profile.id) return;
          await persistCallRecord(call, "busy");
          callSounds.playEndBeep();
          showTransientNotice(`${call.peerName} sedang dalam panggilan lain.`);
          cleanupCallResources();
        })
        .on("broadcast", { event: "hangup" }, async ({ payload }) => {
          if (payload?.senderId === profile.id) return;
          if (call.direction === "outgoing") {
            const dur = connectedAtRef.current
              ? Math.floor((Date.now() - connectedAtRef.current) / 1000)
              : undefined;
            await persistCallRecord(
              call,
              connectedAtRef.current ? "completed" : "missed",
              dur
            );
          }
          callSounds.playEndBeep();
          showTransientNotice(`Panggilan dengan ${call.peerName} berakhir.`);
          cleanupCallResources();
        })
        .on("broadcast", { event: "mute-state" }, ({ payload }) => {
          if (payload?.senderId === profile.id) return;
          setPeerMuted(Boolean(payload?.muted));
        });
    },
    [
      cleanupCallResources,
      flushIceQueue,
      persistCallRecord,
      profile.id,
      showTransientNotice,
      syncCallState,
    ]
  );

  const sendInviteToPeerInbox = useCallback(
    async (
      peerId: string,
      event: "call-invite" | "call-cancel",
      payload: Record<string, unknown>
    ) => {
      const inbox = supabaseRef.current.channel(`call-inbox-${peerId}`);
      const ok = await waitForSubscribed(inbox, 4000);
      if (ok) {
        await inbox.send({
          type: "broadcast",
          event,
          payload,
        });
      }
      window.setTimeout(() => {
        void supabaseRef.current.removeChannel(inbox);
      }, 400);
      return ok;
    },
    []
  );

  const startCall = useCallback(
    async (peer: ChatContact) => {
      if (callStateRef.current !== "idle") {
        showTransientNotice("Masih ada panggilan lain yang sedang berlangsung.");
        return;
      }

      const stream = await requestMicrophone();
      if (!stream) return;
      localStreamRef.current = stream;

      const callId = crypto.randomUUID();
      const call: ActiveCallInfo = {
        callId,
        peerId: peer.id,
        peerName: peer.full_name,
        peerRole: peer.role,
        direction: "outgoing",
      };

      syncActiveCall(call);
      syncCallState("calling");

      const room = supabaseRef.current.channel(`call-room-${callId}`);
      activeRoomRef.current = room;
      attachRoomHandlers(call, room);
      const joined = await waitForSubscribed(room, 5000);
      if (!joined) {
        showTransientNotice("Gagal terhubung ke saluran telepon. Coba lagi.");
        cleanupCallResources();
        return;
      }

      await createPeerConnection(call, room, stream);

      const invited = await sendInviteToPeerInbox(peer.id, "call-invite", {
        callId,
        fromId: profile.id,
        fromName: profile.full_name,
        fromRole: profile.role,
      });

      if (!invited) {
        await persistCallRecord(call, "failed");
        showTransientNotice("Gagal menghubungi penerima. Coba ulangi.");
        cleanupCallResources();
        return;
      }

      callSounds.start("ringback");

      ringTimerRef.current = window.setTimeout(() => {
        void (async () => {
          if (callStateRef.current !== "calling") return;
          void sendInviteToPeerInbox(peer.id, "call-cancel", { callId });
          await persistCallRecord(call, "missed");
          callSounds.playEndBeep();
          showTransientNotice(`${peer.full_name} tidak menjawab panggilan.`);
          cleanupCallResources();
        })();
      }, CALL_RING_TIMEOUT_MS);
    },
    [
      attachRoomHandlers,
      cleanupCallResources,
      createPeerConnection,
      persistCallRecord,
      profile.full_name,
      profile.id,
      profile.role,
      requestMicrophone,
      sendInviteToPeerInbox,
      showTransientNotice,
      syncActiveCall,
      syncCallState,
    ]
  );

  const acceptCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call || callStateRef.current !== "incoming") return;

    callSounds.stop();
    const stream = await requestMicrophone();
    if (!stream) {
      await sendInviteToPeerInbox(call.peerId, "call-cancel", {
        callId: call.callId,
      });
      const tempRoom = supabaseRef.current.channel(`call-room-${call.callId}`);
      if (await waitForSubscribed(tempRoom, 3000)) {
        await tempRoom.send({
          type: "broadcast",
          event: "reject",
          payload: { senderId: profile.id },
        });
      }
      void supabaseRef.current.removeChannel(tempRoom);
      cleanupCallResources();
      return;
    }

    localStreamRef.current = stream;
    syncCallState("connecting");

    const room = supabaseRef.current.channel(`call-room-${call.callId}`);
    activeRoomRef.current = room;
    attachRoomHandlers(call, room);
    const joined = await waitForSubscribed(room, 5000);
    if (!joined) {
      showTransientNotice("Gagal menyambung ke panggilan masuk.");
      cleanupCallResources();
      return;
    }

    await createPeerConnection(call, room, stream);

    await room.send({
      type: "broadcast",
      event: "call-ready",
      payload: { senderId: profile.id },
    });
  }, [
    attachRoomHandlers,
    cleanupCallResources,
    createPeerConnection,
    profile.id,
    requestMicrophone,
    sendInviteToPeerInbox,
    showTransientNotice,
    syncCallState,
  ]);

  const rejectCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call) {
      cleanupCallResources();
      return;
    }
    callSounds.stop();
    const tempRoom = supabaseRef.current.channel(`call-room-${call.callId}`);
    if (await waitForSubscribed(tempRoom, 3000)) {
      await tempRoom.send({
        type: "broadcast",
        event: "reject",
        payload: { senderId: profile.id },
      });
    }
    window.setTimeout(() => {
      void supabaseRef.current.removeChannel(tempRoom);
    }, 350);
    cleanupCallResources();
  }, [cleanupCallResources, profile.id]);

  const endCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call) {
      cleanupCallResources();
      return;
    }

    const wasCalling = callStateRef.current === "calling";
    const dur = connectedAtRef.current
      ? Math.floor((Date.now() - connectedAtRef.current) / 1000)
      : undefined;

    if (activeRoomRef.current) {
      await activeRoomRef.current.send({
        type: "broadcast",
        event: "hangup",
        payload: { senderId: profile.id },
      });
    }
    if (wasCalling) {
      void sendInviteToPeerInbox(call.peerId, "call-cancel", {
        callId: call.callId,
      });
    }
    if (call.direction === "outgoing") {
      await persistCallRecord(
        call,
        connectedAtRef.current
          ? "completed"
          : wasCalling
            ? "cancelled"
            : "missed",
        dur
      );
    }

    callSounds.playEndBeep();
    cleanupCallResources();
  }, [cleanupCallResources, persistCallRecord, profile.id, sendInviteToPeerInbox]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !isMuted;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setIsMuted(nextMuted);
    if (activeRoomRef.current) {
      void activeRoomRef.current.send({
        type: "broadcast",
        event: "mute-state",
        payload: { senderId: profile.id, muted: nextMuted },
      });
    }
  }, [isMuted, profile.id]);

  const unlockRemoteAudio = useCallback(() => {
    const audio = remoteAudioRef.current;
    if (!audio) return;
    void audio
      .play()
      .then(() => setNeedsAudioUnlock(false))
      .catch(() => {});
  }, []);

  // Init contacts + unread counts + audio auto-unlock + service worker
  useEffect(() => {
    callSounds.bindAutoUnlock();
    void registerNotificationSW();
    const prefTimer = window.setTimeout(() => {
      setSoundEnabled(callSounds.isEnabled());
      setNotifPermission(getBrowserNotificationPermission());
    }, 0);
    const t = window.setTimeout(() => {
      void refreshContacts();
      void refreshUnreadCounts();
    }, 100);
    return () => {
      window.clearTimeout(prefTimer);
      window.clearTimeout(t);
    };
  }, [refreshContacts, refreshUnreadCounts]);

  // Catat heartbeat last_seen_at (awal, tiap 2 menit saat aktif, dan saat tab disembunyikan/ditutup)
  useEffect(() => {
    const pingPresence = (keepalive = false) => {
      void fetch("/api/chat/presence", {
        method: "POST",
        cache: "no-store",
        keepalive,
      }).catch(() => {});
    };

    const initialTimer = window.setTimeout(() => {
      pingPresence(false);
    }, 250);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        pingPresence(false);
      }
    }, 120_000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        pingPresence(true);
      } else {
        pingPresence(false);
      }
    };
    const onPageHide = () => pingPresence(true);

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [profile.id]);

  // Global listener untuk aksi cepat Terima / Tolak panggilan dari notifikasi OS (Service Worker)
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data as
        | { type?: string; action?: string; callId?: string | null }
        | undefined;
      if (!payload || payload.type !== "CALL_ACTION") return;
      if (
        payload.callId &&
        activeCallRef.current?.callId &&
        activeCallRef.current.callId !== payload.callId
      ) {
        return;
      }
      if (payload.action === "accept-call") {
        void acceptCall();
      } else if (payload.action === "reject-call") {
        void rejectCall();
      }
    };
    navigator.serviceWorker.addEventListener("message", onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
    };
  }, [acceptCall, rejectCall]);

  // Global Presence, Incoming Call Inbox & Chat Realtime Listener
  useEffect(() => {
    const supabase = supabaseRef.current;

    const presenceChannel = supabase.channel("messenger-presence", {
      config: { presence: { key: profile.id } },
    });

    presenceChannel
      .on("presence", { event: "sync" }, () => {
        const state = presenceChannel.presenceState();
        setOnlineUserIds(new Set(Object.keys(state)));
      })
      .on("presence", { event: "leave" }, ({ key }) => {
        if (!key || key === profile.id) return;
        const leftAtIso = new Date().toISOString();
        setLastSeenByUser((prev) => ({
          ...prev,
          [key]: leftAtIso,
        }));
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await presenceChannel.track({
            user_id: profile.id,
            full_name: profile.full_name,
            role: profile.role,
          });
        }
      });

    const inboxChannel = supabase
      .channel(`call-inbox-${profile.id}`)
      .on("broadcast", { event: "call-invite" }, async ({ payload }) => {
        if (!payload?.callId || !payload?.fromId || payload.fromId === profile.id) {
          return;
        }
        // Jika sedang dalam panggilan lain, kirim sinyal sibuk (busy)
        if (callStateRef.current !== "idle") {
          const busyRoom = supabase.channel(`call-room-${payload.callId}`);
          if (await waitForSubscribed(busyRoom, 3000)) {
            await busyRoom.send({
              type: "broadcast",
              event: "busy",
              payload: { senderId: profile.id },
            });
          }
          window.setTimeout(() => {
            void supabase.removeChannel(busyRoom);
          }, 350);
          return;
        }

        const incoming: ActiveCallInfo = {
          callId: String(payload.callId),
          peerId: String(payload.fromId),
          peerName: String(payload.fromName ?? "Pengguna"),
          peerRole: payload.fromRole === "admin" ? "admin" : "user",
          direction: "incoming",
        };
        syncActiveCall(incoming);
        syncCallState("incoming");
        callSounds.start("ringtone");
        void showBrowserNotification({
          title: `Panggilan Masuk · ${incoming.peerName}`,
          body: `${incoming.peerRole === "admin" ? "Admin" : "Sales"} sedang menelepon Anda.`,
          tag: `call-${incoming.callId}`,
          url: profile.role === "admin" ? "/admin/chat" : "/chat",
          requireInteraction: true,
          vibrate: [380, 140, 380],
          actions: [
            { action: "accept-call", title: "Terima", type: "button" },
            { action: "reject-call", title: "Tolak", type: "button" },
          ],
          data: { callId: incoming.callId },
        });
      })
      .on("broadcast", { event: "call-cancel" }, ({ payload }) => {
        if (
          callStateRef.current === "incoming" &&
          activeCallRef.current?.callId === payload?.callId
        ) {
          cleanupCallResources();
          showTransientNotice("Panggilan masuk dibatalkan.");
        }
      })
      .subscribe();

    const messagesChannel = supabase
      .channel(`chat-messages-global-${profile.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_messages" },
        (payload) => {
          const evt = payload.eventType as "INSERT" | "UPDATE" | "DELETE";
          const row = (evt === "DELETE" ? payload.old : payload.new) as ChatMessage;
          if (!row?.id) return;

          // Teruskan ke ChatWorkspace jika sedang terbuka
          for (const listener of messageListenersRef.current) {
            listener(evt, row);
          }

          if (evt === "INSERT" && row.sender_id !== profile.id && !row.is_deleted) {
            if (row.created_at) {
              setLastSeenByUser((prev) => ({
                ...prev,
                [row.sender_id]: row.created_at,
              }));
            }
            const onChatPage =
              typeof window !== "undefined" &&
              (window.location.pathname === "/chat" ||
                window.location.pathname === "/admin/chat");
            const isTabVisible =
              typeof document !== "undefined" &&
              document.visibilityState === "visible";

            const chatUrl = profile.role === "admin" ? "/admin/chat" : "/chat";
            const senderName =
              contactsRef.current.find((c) => c.id === row.sender_id)
                ?.full_name ?? "Pengguna";
            const previewText =
              row.body.length > 120 ? `${row.body.slice(0, 117)}...` : row.body;

            if (row.room_type === "group") {
              const viewingGroup =
                onChatPage &&
                isTabVisible &&
                activeRoomKeyRef.current === "group";
              if (!onChatPage || activeRoomKeyRef.current !== "group") {
                setGroupUnread((prev) => prev + 1);
              }
              if (!viewingGroup && row.message_type === "text") {
                callSounds.playMessageChime();
                void showBrowserNotification({
                  title: `Grup Semua Tim · ${senderName}`,
                  body: previewText,
                  tag: `chat-group-${row.id}`,
                  url: chatUrl,
                  vibrate: [100],
                  actions: [
                    {
                      action: "reply",
                      title: "Balas",
                      type: "text",
                      placeholder: "Tulis balasan ke grup...",
                    },
                    { action: "open", title: "Buka Chat", type: "button" },
                  ],
                  data: {
                    roomType: "group",
                    recipientId: null,
                    replyToId: row.id,
                    targetName: "Grup Semua Tim",
                  },
                });
              }
            } else if (row.recipient_id === profile.id) {
              const viewingPeer =
                onChatPage &&
                isTabVisible &&
                activeRoomKeyRef.current === row.sender_id;
              if (!onChatPage || activeRoomKeyRef.current !== row.sender_id) {
                setUnreadBySender((prev) => ({
                  ...prev,
                  [row.sender_id]: (prev[row.sender_id] ?? 0) + 1,
                }));
              }
              if (!viewingPeer && row.message_type === "text") {
                callSounds.playMessageChime();
                void showBrowserNotification({
                  title: `Pesan Baru · ${senderName}`,
                  body: previewText,
                  tag: `chat-dm-${row.sender_id}`,
                  url: chatUrl,
                  vibrate: [100],
                  actions: [
                    {
                      action: "reply",
                      title: "Balas",
                      type: "text",
                      placeholder: `Balas ${senderName}...`,
                    },
                    { action: "open", title: "Buka Chat", type: "button" },
                  ],
                  data: {
                    roomType: "direct",
                    recipientId: row.sender_id,
                    replyToId: row.id,
                    targetName: senderName,
                  },
                });
              }
            }
          } else if (evt === "UPDATE" || evt === "DELETE") {
            void refreshUnreadCounts();
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(presenceChannel);
      void supabase.removeChannel(inboxChannel);
      void supabase.removeChannel(messagesChannel);
      cleanupCallResources();
    };
  }, [
    cleanupCallResources,
    profile.full_name,
    profile.id,
    profile.role,
    refreshUnreadCounts,
    showTransientNotice,
    syncActiveCall,
    syncCallState,
  ]);

  const unreadTotal = useMemo(() => {
    let total = groupUnread;
    for (const key of Object.keys(unreadBySender)) {
      total += unreadBySender[key] ?? 0;
    }
    return total;
  }, [groupUnread, unreadBySender]);

  const value = useMemo<MessengerContextValue>(
    () => ({
      currentUser: profile,
      contacts,
      contactsLoading,
      refreshContacts,
      onlineUserIds,
      lastSeenByUser,
      unreadTotal,
      unreadBySender,
      groupUnread,
      markDirectRead,
      markGroupRead,
      setActiveRoomKey,
      soundEnabled,
      toggleSound,
      notifPermission,
      requestNotifPermission,
      schemaMissing,
      setSchemaMissing,
      registerMessageListener,
      callState,
      activeCall,
      callDurationSec,
      isMuted,
      peerMuted,
      callQuality,
      callRttMs,
      turnConfigured,
      callNotice,
      clearCallNotice,
      startCall,
      acceptCall,
      rejectCall,
      endCall,
      toggleMute,
    }),
    [
      profile,
      contacts,
      contactsLoading,
      refreshContacts,
      onlineUserIds,
      lastSeenByUser,
      unreadTotal,
      unreadBySender,
      groupUnread,
      markDirectRead,
      markGroupRead,
      setActiveRoomKey,
      soundEnabled,
      toggleSound,
      notifPermission,
      requestNotifPermission,
      schemaMissing,
      registerMessageListener,
      callState,
      activeCall,
      callDurationSec,
      isMuted,
      peerMuted,
      callQuality,
      callRttMs,
      turnConfigured,
      callNotice,
      clearCallNotice,
      startCall,
      acceptCall,
      rejectCall,
      endCall,
      toggleMute,
    ]
  );

  return (
    <MessengerContext.Provider value={value}>
      {children}

      {/* Elemen audio tersembunyi untuk suara lawan bicara */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Toast notifikasi status panggilan */}
      {callNotice && callState === "idle" && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-xs text-[#0F172A] shadow-md"
        >
          <Phone className="h-4 w-4 shrink-0 text-[#0F766E]" strokeWidth={1.75} />
          <span className="flex-1">{callNotice}</span>
          <button
            type="button"
            onClick={clearCallNotice}
            className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Modal Panggilan Masuk (aktif di semua halaman) */}
      {callState === "incoming" && activeCall && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={`Panggilan masuk dari ${activeCall.peerName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-lg">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#BBF7D0] bg-[#F0FDF4] text-sm font-semibold text-[#15803D]">
                {getInitials(activeCall.peerName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                  <PhoneIncoming className="h-3.5 w-3.5 animate-pulse" strokeWidth={2} />
                  Panggilan Suara Masuk
                </div>
                <p className="truncate text-base font-semibold text-[#0F172A]">
                  {activeCall.peerName}
                </p>
                <p className="text-xs text-[#64748B]">
                  {activeCall.peerRole === "admin" ? "Admin" : "Sales"}
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <Button
                type="button"
                variant="destructive"
                className="h-11"
                onClick={() => void rejectCall()}
              >
                <PhoneOff className="h-4 w-4" strokeWidth={1.75} />
                Tolak
              </Button>
              <Button
                type="button"
                variant="sales"
                className="h-11"
                onClick={() => void acceptCall()}
              >
                <Phone className="h-4 w-4" strokeWidth={1.75} />
                Terima
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Widget Panggilan Aktif Mengambang (tetap tersambung saat pindah halaman) */}
      {callState !== "idle" && callState !== "incoming" && activeCall && (
        <div
          role="region"
          aria-label="Panggilan suara aktif"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-xs rounded-xl border border-[#CBD5E1] bg-white p-3.5 shadow-lg"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#99F6E4] bg-[#F0FDFA] text-xs font-semibold text-[#0F766E]">
              {getInitials(activeCall.peerName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[#0F172A]">
                {activeCall.peerName}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569] tabular-nums">
                {callState === "calling" && <span>Memanggil...</span>}
                {callState === "connecting" && (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} />
                    Menyambungkan...
                  </span>
                )}
                {callState === "reconnecting" && (
                  <span className="inline-flex items-center gap-1 text-[#B45309]">
                    <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} />
                    Menyambung ulang...
                  </span>
                )}
                {callState === "connected" && (
                  <>
                    <span className="font-mono font-medium text-[#15803D]">
                      {formatDuration(callDurationSec)}
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 font-mono text-[10px]",
                        callQuality === "good"
                          ? "text-[#15803D]"
                          : callQuality === "fair"
                            ? "text-[#B45309]"
                            : callQuality === "poor"
                              ? "text-[#BE123C]"
                              : "text-[#64748B]"
                      )}
                    >
                      <Wifi className="h-3 w-3" strokeWidth={1.75} />
                      {callRttMs !== null ? `${callRttMs}ms` : "..."}
                    </span>
                  </>
                )}
                {peerMuted && (
                  <span className="rounded border border-[#FDE68A] bg-[#FFFBEB] px-1 py-0 text-[9px] font-medium text-[#B45309]">
                    Lawan mute
                  </span>
                )}
              </div>
            </div>
          </div>

          {needsAudioUnlock && (
            <button
              type="button"
              onClick={unlockRemoteAudio}
              className="mt-2.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-[#FDE68A] bg-[#FFFBEB] text-xs font-medium text-[#B45309] cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Ketuk untuk Aktifkan Suara
            </button>
          )}

          <div className="mt-3 flex items-center gap-2">
            <Button
              type="button"
              variant={isMuted ? "request" : "outline"}
              size="sm"
              className="h-10 flex-1"
              onClick={toggleMute}
            >
              {isMuted ? (
                <>
                  <MicOff className="h-4 w-4" strokeWidth={1.75} />
                  Unmute
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4" strokeWidth={1.75} />
                  Mute
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="h-10 flex-1"
              onClick={() => void endCall()}
            >
              <PhoneOff className="h-4 w-4" strokeWidth={1.75} />
              Tutup
            </Button>
          </div>
        </div>
      )}
    </MessengerContext.Provider>
  );
}

export function useMessenger() {
  const ctx = useContext(MessengerContext);
  if (!ctx) {
    throw new Error("useMessenger harus digunakan di dalam MessengerProvider.");
  }
  return ctx;
}
