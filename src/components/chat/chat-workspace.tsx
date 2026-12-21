"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Forward,
  Info,
  Loader2,
  MessageSquare,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  Reply,
  Search,
  Send,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { ChatEmojiButton } from "@/components/chat/chat-emoji-button";
import {
  isMissingChatTableError,
  useMessenger,
} from "@/components/chat/messenger-provider";
import { showBrowserNotification } from "@/lib/browser-notifications";
import { callSounds } from "@/lib/call-sounds";
import {
  formatDateID,
  formatDateTimeWIB,
  formatLastSeenID,
  formatTimeWIB,
  toDateWIB,
} from "@/lib/date";
import { createClient } from "@/lib/supabase/client";
import { cn, normalizeSearch } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type {
  CallMeta,
  ChatContact,
  ChatMessage,
  ChatMessageRead,
  Json,
} from "@/types/database";

type SelectedRoom =
  | { type: "group" }
  | { type: "direct"; peer: ChatContact };

type RoleFilter = "all" | "admin" | "user";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function parseCallMeta(value: unknown): CallMeta | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  const outcome = rec.outcome;
  if (
    outcome !== "completed" &&
    outcome !== "missed" &&
    outcome !== "cancelled" &&
    outcome !== "rejected" &&
    outcome !== "busy" &&
    outcome !== "failed"
  ) {
    return null;
  }
  return {
    call_id: typeof rec.call_id === "string" ? rec.call_id : "",
    outcome,
    duration_sec:
      typeof rec.duration_sec === "number" ? rec.duration_sec : undefined,
  };
}

function formatCallDurationShort(sec: number | undefined): string {
  if (typeof sec !== "number" || !Number.isFinite(sec)) return "";
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return ` (${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")})`;
}

function getCallDisplay(
  callMeta: CallMeta | null,
  fallbackBody: string,
  isOutgoing: boolean
): {
  label: string;
  isBad: boolean;
  tone: "success" | "danger" | "neutral";
  icon: "outgoing" | "incoming" | "missed" | "off";
  actionLabel: string;
} {
  const actionLabel = isOutgoing ? "Telepon Lagi" : "Telepon Balik";
  if (!callMeta) {
    return {
      label: fallbackBody,
      isBad: false,
      tone: "neutral",
      icon: isOutgoing ? "outgoing" : "incoming",
      actionLabel,
    };
  }

  switch (callMeta.outcome) {
    case "completed":
      return {
        label: isOutgoing
          ? `Panggilan keluar selesai${formatCallDurationShort(callMeta.duration_sec)}`
          : `Panggilan masuk selesai${formatCallDurationShort(callMeta.duration_sec)}`,
        isBad: false,
        tone: "success",
        icon: isOutgoing ? "outgoing" : "incoming",
        actionLabel,
      };
    case "cancelled":
      return {
        label: isOutgoing
          ? "Panggilan dibatalkan"
          : "Panggilan tidak terjawab",
        isBad: !isOutgoing,
        tone: isOutgoing ? "neutral" : "danger",
        icon: isOutgoing ? "off" : "missed",
        actionLabel,
      };
    case "missed":
      return {
        label: isOutgoing
          ? "Panggilan tidak merespon"
          : "Panggilan tidak terjawab",
        isBad: true,
        tone: "danger",
        icon: isOutgoing ? "outgoing" : "missed",
        actionLabel,
      };
    case "rejected":
      return {
        label: isOutgoing
          ? "Panggilan ditolak"
          : "Anda menolak panggilan",
        isBad: true,
        tone: "danger",
        icon: "off",
        actionLabel,
      };
    case "busy":
      return {
        label: isOutgoing
          ? "Penerima sedang sibuk"
          : "Panggilan tidak terjawab",
        isBad: true,
        tone: "danger",
        icon: isOutgoing ? "off" : "missed",
        actionLabel,
      };
    case "failed":
      return {
        label: "Panggilan gagal tersambung",
        isBad: true,
        tone: "danger",
        icon: "off",
        actionLabel,
      };
  }
}

function isForwardedMessage(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return (value as Record<string, unknown>).forwarded === true;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderHighlightedText(
  text: string,
  query: string,
  isActiveMatch: boolean
) {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const regex = new RegExp(`(${escapeRegExp(trimmed)})`, "gi");
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  const lower = trimmed.toLowerCase();
  return parts.map((part, i) =>
    part.toLowerCase() === lower ? (
      <mark
        key={i}
        className={cn(
          "rounded-sm px-0.5 text-slate-950",
          isActiveMatch ? "bg-amber-400" : "bg-amber-200"
        )}
      >
        {part}
      </mark>
    ) : (
      part
    )
  );
}

function isMissingReadsTableError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  const msg = (err.message ?? "").toLowerCase();
  return (
    msg.includes("chat_message_reads") &&
    (msg.includes("does not exist") || msg.includes("not found"))
  );
}

export function ChatWorkspace() {
  const {
    currentUser,
    contacts,
    contactsLoading,
    onlineUserIds,
    lastSeenByUser,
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
    startCall,
  } = useMessenger();

  const supabaseRef = useRef(createClient());
  const isAdmin = currentUser.role === "admin";

  const [selectedRoom, setSelectedRoom] = useState<SelectedRoom>({
    type: "group",
  });
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [contactSearch, setContactSearch] = useState("");

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [lastPreviewByRoom, setLastPreviewByRoom] = useState<
    Record<string, { text: string; created_at: string }>
  >({});

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [forwardSearch, setForwardSearch] = useState("");
  const [forwardRoleFilter, setForwardRoleFilter] = useState<RoleFilter>("all");
  const [forwardGroupSelected, setForwardGroupSelected] = useState(false);
  const [forwardSelectedIds, setForwardSelectedIds] = useState<Set<string>>(
    () => new Set()
  );
  const [forwarding, setForwarding] = useState(false);
  const [forwardError, setForwardError] = useState<string | null>(null);
  const [groupReadsByMsg, setGroupReadsByMsg] = useState<
    Record<string, ChatMessageRead[]>
  >({});
  const [readsSchemaMissing, setReadsSchemaMissing] = useState(false);
  const [infoMsg, setInfoMsg] = useState<ChatMessage | null>(null);
  const [msgSearchOpen, setMsgSearchOpen] = useState(false);
  const [msgSearchQuery, setMsgSearchQuery] = useState("");
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);

  // Perbarui jam lokal tiap 30 detik agar label "X menit lalu" bergerak otomatis
  useEffect(() => {
    const t = window.setTimeout(() => setNowMs(Date.now()), 0);
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(id);
    };
  }, []);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const msgSearchInputRef = useRef<HTMLInputElement | null>(null);
  const msgNodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const adjustTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el || el.offsetParent === null) return;
    const MIN_HEIGHT = 44;
    const MAX_HEIGHT = 200;
    const borderHeight = Math.max(0, el.offsetHeight - el.clientHeight);
    el.style.height = "auto";
    const fullHeight = el.scrollHeight + borderHeight;
    const nextHeight = Math.min(Math.max(MIN_HEIGHT, fullHeight), MAX_HEIGHT);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = fullHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, []);

  // Auto-lebar ke atas saat mengetik pesan panjang & kembali normal saat dihapus/dikirim
  useEffect(() => {
    adjustTextareaHeight();
  }, [draft, selectedRoom, mobileShowThread, adjustTextareaHeight]);

  useEffect(() => {
    const handleResize = () => adjustTextareaHeight();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [adjustTextareaHeight]);

  const contactMap = useMemo(() => {
    const map = new Map<string, ChatContact>();
    map.set(currentUser.id, {
      id: currentUser.id,
      full_name: currentUser.full_name,
      role: currentUser.role,
    });
    for (const c of contacts) map.set(c.id, c);
    return map;
  }, [contacts, currentUser.full_name, currentUser.id, currentUser.role]);

  const messageMap = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const messageMapRef = useRef<Map<string, ChatMessage>>(new Map());
  useEffect(() => {
    messageMapRef.current = messageMap;
  }, [messageMap]);

  const normalizedMsgSearch = useMemo(
    () => normalizeSearch(msgSearchQuery),
    [msgSearchQuery]
  );

  const searchMatches = useMemo(() => {
    if (!msgSearchOpen || !normalizedMsgSearch) return [];
    const matchedIds: string[] = [];
    for (const msg of messages) {
      if (msg.is_deleted) continue;
      if (msg.message_type === "call") {
        const display = getCallDisplay(
          parseCallMeta(msg.call_meta),
          msg.body,
          msg.sender_id === currentUser.id
        );
        if (normalizeSearch(display.label).includes(normalizedMsgSearch)) {
          matchedIds.push(msg.id);
        }
        continue;
      }
      if (normalizeSearch(msg.body).includes(normalizedMsgSearch)) {
        matchedIds.push(msg.id);
        continue;
      }
      if (selectedRoom.type === "group") {
        const senderName = contactMap.get(msg.sender_id)?.full_name ?? "";
        if (normalizeSearch(senderName).includes(normalizedMsgSearch)) {
          matchedIds.push(msg.id);
        }
      }
    }
    return matchedIds;
  }, [
    contactMap,
    currentUser.id,
    messages,
    msgSearchOpen,
    normalizedMsgSearch,
    selectedRoom.type,
  ]);

  const searchMatchSet = useMemo(
    () => new Set(searchMatches),
    [searchMatches]
  );

  const effectiveMatchIdx = useMemo(() => {
    if (searchMatches.length === 0) return -1;
    if (activeMatchId) {
      const found = searchMatches.indexOf(activeMatchId);
      if (found >= 0) return found;
    }
    return searchMatches.length - 1;
  }, [searchMatches, activeMatchId]);

  const activeMatchMsgId =
    effectiveMatchIdx >= 0 ? searchMatches[effectiveMatchIdx] : null;

  function openMsgSearch() {
    setMsgSearchOpen(true);
    window.setTimeout(() => {
      msgSearchInputRef.current?.focus();
    }, 0);
  }

  function closeMsgSearch() {
    setMsgSearchOpen(false);
    setMsgSearchQuery("");
    setActiveMatchId(null);
  }

  function jumpToOlderMatch() {
    if (searchMatches.length === 0) return;
    const nextIdx =
      effectiveMatchIdx <= 0 ? searchMatches.length - 1 : effectiveMatchIdx - 1;
    setActiveMatchId(searchMatches[nextIdx]);
  }

  function jumpToNewerMatch() {
    if (searchMatches.length === 0) return;
    const nextIdx =
      effectiveMatchIdx >= searchMatches.length - 1 ? 0 : effectiveMatchIdx + 1;
    setActiveMatchId(searchMatches[nextIdx]);
  }

  const filteredContacts = useMemo(() => {
    const q = normalizeSearch(contactSearch);
    return contacts
      .filter((c) => {
        if (roleFilter !== "all" && c.role !== roleFilter) return false;
        if (!q) return true;
        return (
          normalizeSearch(c.full_name).includes(q) ||
          normalizeSearch(c.role === "admin" ? "admin" : "sales").includes(q)
        );
      })
      .sort((a, b) => {
        const aUnread = unreadBySender[a.id] ?? 0;
        const bUnread = unreadBySender[b.id] ?? 0;
        if (aUnread !== bUnread) return bUnread - aUnread;
        const aOnline = onlineUserIds.has(a.id) ? 1 : 0;
        const bOnline = onlineUserIds.has(b.id) ? 1 : 0;
        if (aOnline !== bOnline) return bOnline - aOnline;
        return a.full_name.localeCompare(b.full_name);
      });
  }, [contacts, contactSearch, roleFilter, unreadBySender, onlineUserIds]);

  const onlineCount = useMemo(() => {
    let count = 0;
    for (const c of contacts) {
      if (onlineUserIds.has(c.id)) count += 1;
    }
    return count;
  }, [contacts, onlineUserIds]);

  const forwardFilteredContacts = useMemo(() => {
    const q = normalizeSearch(forwardSearch);
    return contacts
      .filter((c) => {
        if (forwardRoleFilter !== "all" && c.role !== forwardRoleFilter) {
          return false;
        }
        if (!q) return true;
        return (
          normalizeSearch(c.full_name).includes(q) ||
          normalizeSearch(c.role === "admin" ? "admin" : "sales").includes(q)
        );
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [contacts, forwardSearch, forwardRoleFilter]);

  const forwardTargetCount =
    (forwardGroupSelected ? 1 : 0) + forwardSelectedIds.size;

  function openForwardDialog(msg: ChatMessage) {
    setForwardMsg(msg);
    setForwardSearch("");
    setForwardRoleFilter("all");
    setForwardGroupSelected(false);
    setForwardSelectedIds(new Set());
    setForwardError(null);
  }

  function toggleForwardContact(userId: string) {
    setForwardSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  async function handleConfirmForward() {
    if (!forwardMsg || forwarding || schemaMissing) return;
    if (forwardTargetCount === 0) {
      setForwardError("Pilih minimal satu tujuan (grup atau kontak).");
      return;
    }

    setForwarding(true);
    setForwardError(null);

    const originalSender =
      contactMap.get(forwardMsg.sender_id)?.full_name ?? null;
    const forwardMeta: Json = {
      forwarded: true,
      ...(originalSender ? { original_sender_name: originalSender } : {}),
    };

    const rowsToInsert: Array<{
      room_type: "group" | "direct";
      sender_id: string;
      recipient_id: string | null;
      message_type: "text";
      body: string;
      reply_to_id: null;
      call_meta: Json;
    }> = [];

    if (forwardGroupSelected) {
      rowsToInsert.push({
        room_type: "group",
        sender_id: currentUser.id,
        recipient_id: null,
        message_type: "text",
        body: forwardMsg.body,
        reply_to_id: null,
        call_meta: forwardMeta,
      });
    }

    for (const recipientId of forwardSelectedIds) {
      if (recipientId === currentUser.id) continue;
      rowsToInsert.push({
        room_type: "direct",
        sender_id: currentUser.id,
        recipient_id: recipientId,
        message_type: "text",
        body: forwardMsg.body,
        reply_to_id: null,
        call_meta: forwardMeta,
      });
    }

    try {
      const { data, error } = await supabaseRef.current
        .from("chat_messages")
        .insert(rowsToInsert)
        .select("*");

      if (isMissingChatTableError(error)) {
        setSchemaMissing(true);
        setForwardError("Tabel chat belum tersedia di database.");
        return;
      }
      if (error) {
        setForwardError(error.message);
        return;
      }

      const insertedRows = (data ?? []) as ChatMessage[];
      if (insertedRows.length > 0) {
        setLastPreviewByRoom((prev) => {
          const next = { ...prev };
          for (const row of insertedRows) {
            const key =
              row.room_type === "group" ? "group" : (row.recipient_id ?? "");
            if (key) {
              next[key] = { text: row.body, created_at: row.created_at };
            }
          }
          return next;
        });

        const matchingCurrent = insertedRows.filter((row) =>
          selectedRoom.type === "group"
            ? row.room_type === "group"
            : row.room_type === "direct" &&
              row.recipient_id === selectedRoom.peer.id
        );
        if (matchingCurrent.length > 0) {
          setMessages((prev) => {
            const merged = [...prev];
            for (const row of matchingCurrent) {
              if (!merged.some((m) => m.id === row.id)) merged.push(row);
            }
            return merged;
          });
        }
      }

      const targetSummary =
        rowsToInsert.length === 1
          ? forwardGroupSelected
            ? "Grup Semua Tim"
            : (contactMap.get([...forwardSelectedIds][0] ?? "")?.full_name ??
              "1 kontak")
          : `${rowsToInsert.length} tujuan`;

      setForwardMsg(null);
      setForwardGroupSelected(false);
      setForwardSelectedIds(new Set());
      const noticeText = `Pesan diteruskan ke ${targetSummary}.`;
      setChatNotice(noticeText);
      window.setTimeout(() => {
        setChatNotice((cur) => (cur === noticeText ? null : cur));
      }, 4000);
    } finally {
      setForwarding(false);
    }
  }

  const loadLastPreviews = useCallback(async () => {
    const { data, error } = await supabaseRef.current
      .from("chat_messages")
      .select("id, room_type, sender_id, recipient_id, message_type, body, call_meta, is_deleted, created_at")
      .order("created_at", { ascending: false })
      .limit(250);

    if (isMissingChatTableError(error)) {
      setSchemaMissing(true);
      return;
    }
    if (!data) return;

    const previews: Record<string, { text: string; created_at: string }> = {};
    for (const row of data) {
      const key =
        row.room_type === "group"
          ? "group"
          : row.sender_id === currentUser.id
            ? (row.recipient_id ?? "")
            : row.sender_id;
      if (!key || previews[key]) continue;
      previews[key] = {
        text: row.is_deleted
          ? "Pesan telah dihapus"
          : row.message_type === "call"
            ? getCallDisplay(
                parseCallMeta(row.call_meta),
                row.body,
                row.sender_id === currentUser.id
              ).label
            : row.body,
        created_at: row.created_at,
      };
    }
    setLastPreviewByRoom(previews);
  }, [currentUser.id, setSchemaMissing]);

  const loadGroupReads = useCallback(async (messageIds: string[]) => {
    if (messageIds.length === 0) {
      setGroupReadsByMsg({});
      return;
    }
    const { data, error } = await supabaseRef.current
      .from("chat_message_reads")
      .select("message_id, user_id, read_at")
      .in("message_id", messageIds)
      .order("read_at", { ascending: true });

    if (isMissingReadsTableError(error)) {
      setReadsSchemaMissing(true);
      setGroupReadsByMsg({});
      return;
    }
    if (error || !data) return;

    setReadsSchemaMissing(false);
    const grouped: Record<string, ChatMessageRead[]> = {};
    for (const row of data as ChatMessageRead[]) {
      if (!grouped[row.message_id]) grouped[row.message_id] = [];
      grouped[row.message_id].push(row);
    }
    setGroupReadsByMsg(grouped);
  }, []);

  const loadRoomMessages = useCallback(
    async (room: SelectedRoom) => {
      setLoadingMessages(true);
      setChatError(null);
      const supabase = supabaseRef.current;

      const query =
        room.type === "group"
          ? supabase
              .from("chat_messages")
              .select("*")
              .eq("room_type", "group")
              .order("created_at", { ascending: false })
              .limit(120)
          : supabase
              .from("chat_messages")
              .select("*")
              .eq("room_type", "direct")
              .or(
                `and(sender_id.eq.${currentUser.id},recipient_id.eq.${room.peer.id}),and(sender_id.eq.${room.peer.id},recipient_id.eq.${currentUser.id})`
              )
              .order("created_at", { ascending: false })
              .limit(120);

      const { data, error } = await query;
      if (isMissingChatTableError(error)) {
        setSchemaMissing(true);
        setMessages([]);
        setLoadingMessages(false);
        return;
      }
      if (error) {
        setChatError(error.message);
        setLoadingMessages(false);
        return;
      }

      setSchemaMissing(false);
      const sorted = ((data ?? []) as ChatMessage[]).reverse();
      setMessages(sorted);
      setLoadingMessages(false);

      if (room.type === "group") {
        markGroupRead();
        const ownGroupIds = sorted
          .filter((m) => m.sender_id === currentUser.id)
          .map((m) => m.id);
        void loadGroupReads(ownGroupIds);
      } else {
        setGroupReadsByMsg({});
        void markDirectRead(room.peer.id);
      }
    },
    [currentUser.id, loadGroupReads, markDirectRead, markGroupRead, setSchemaMissing]
  );

  // Realtime: pantau siapa saja yang baru membaca pesan di Grup Semua Tim
  useEffect(() => {
    if (selectedRoom.type !== "group") return;
    const supabase = supabaseRef.current;
    const channel = supabase
      .channel(`chat-group-reads-${currentUser.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_message_reads" },
        (payload) => {
          const row = payload.new as ChatMessageRead | undefined;
          if (!row?.message_id || !row?.user_id) return;
          // Hanya tampilkan & simpan status baca untuk pesan milik sendiri
          const targetMsg = messageMapRef.current.get(row.message_id);
          if (targetMsg && targetMsg.sender_id !== currentUser.id) return;
          setReadsSchemaMissing(false);
          setGroupReadsByMsg((prev) => {
            const existing = prev[row.message_id] ?? [];
            if (existing.some((r) => r.user_id === row.user_id)) return prev;
            return {
              ...prev,
              [row.message_id]: [...existing, row],
            };
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUser.id, selectedRoom.type]);

  // Beritahu MessengerProvider room mana yang sedang aktif (agar suara notif akurat)
  useEffect(() => {
    setActiveRoomKey(
      selectedRoom.type === "group" ? "group" : selectedRoom.peer.id
    );
    return () => {
      setActiveRoomKey(null);
    };
  }, [selectedRoom, setActiveRoomKey]);

  // Muat pesan & preview saat room berubah
  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadRoomMessages(selectedRoom);
      void loadLastPreviews();
    }, 50);
    return () => window.clearTimeout(t);
  }, [loadLastPreviews, loadRoomMessages, selectedRoom]);

  // Dengarkan event Realtime dari MessengerProvider
  useEffect(() => {
    return registerMessageListener((evt, msg) => {
      const roomKey =
        msg.room_type === "group"
          ? "group"
          : msg.sender_id === currentUser.id
            ? (msg.recipient_id ?? "")
            : msg.sender_id;

      if (evt === "INSERT" && roomKey) {
        const previewText = msg.is_deleted
          ? "Pesan telah dihapus"
          : msg.message_type === "call"
            ? getCallDisplay(
                parseCallMeta(msg.call_meta),
                msg.body,
                msg.sender_id === currentUser.id
              ).label
            : msg.body;
        setLastPreviewByRoom((prev) => ({
          ...prev,
          [roomKey]: {
            text: previewText,
            created_at: msg.created_at,
          },
        }));
      }

      const belongsToCurrent =
        selectedRoom.type === "group"
          ? msg.room_type === "group"
          : msg.room_type === "direct" &&
            ((msg.sender_id === currentUser.id &&
              msg.recipient_id === selectedRoom.peer.id) ||
              (msg.sender_id === selectedRoom.peer.id &&
                msg.recipient_id === currentUser.id));

      if (!belongsToCurrent) return;

      if (evt === "INSERT") {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
        if (msg.sender_id !== currentUser.id) {
          if (selectedRoom.type === "group") {
            markGroupRead();
          } else {
            void markDirectRead(selectedRoom.peer.id);
          }
        }
      } else if (evt === "UPDATE") {
        setMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, ...msg } : m))
        );
      } else if (evt === "DELETE") {
        setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      }
    });
  }, [
    currentUser.id,
    markDirectRead,
    markGroupRead,
    registerMessageListener,
    selectedRoom,
  ]);

  // Scroll otomatis ke pesan hasil pencarian yang sedang dipilih
  useEffect(() => {
    if (!msgSearchOpen || !activeMatchMsgId) return;
    const el = msgNodeRefs.current.get(activeMatchMsgId);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeMatchMsgId, msgSearchOpen]);

  // Auto-scroll ke bawah saat pesan baru masuk (ditunda saat sedang mencari pesan)
  useEffect(() => {
    if (msgSearchOpen && normalizedMsgSearch) return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, selectedRoom, msgSearchOpen, normalizedMsgSearch]);

  function handleInsertEmoji(emoji: string) {
    const el = textareaRef.current;
    if (!el) {
      setDraft((prev) => prev + emoji);
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const nextCursor = start + emoji.length;
    setDraft((prev) => prev.slice(0, start) + emoji + prev.slice(end));
    window.requestAnimationFrame(() => {
      const currentEl = textareaRef.current;
      if (!currentEl) return;
      if (
        typeof window.matchMedia === "function" &&
        window.matchMedia("(pointer: fine)").matches
      ) {
        currentEl.focus();
      }
      try {
        currentEl.setSelectionRange(nextCursor, nextCursor);
      } catch {
        // Abaikan jika browser tidak mendukung setSelectionRange pada state saat ini
      }
    });
  }

  function openRoom(room: SelectedRoom) {
    setSelectedRoom(room);
    setReplyTo(null);
    setChatError(null);
    setMsgSearchOpen(false);
    setMsgSearchQuery("");
    setActiveMatchId(null);
    setMobileShowThread(true);
  }

  async function handleSend() {
    const trimmed = draft.trim();
    if (!trimmed || sending || schemaMissing) return;
    if (trimmed.length > 2000) {
      setChatError("Pesan maksimal 2.000 karakter.");
      return;
    }

    setSending(true);
    setChatError(null);

    try {
      const { data, error } = await supabaseRef.current
        .from("chat_messages")
        .insert({
          room_type: selectedRoom.type,
          sender_id: currentUser.id,
          recipient_id:
            selectedRoom.type === "direct" ? selectedRoom.peer.id : null,
          message_type: "text",
          body: trimmed,
          reply_to_id: replyTo?.id ?? null,
        })
        .select("*")
        .single();

      if (isMissingChatTableError(error)) {
        setSchemaMissing(true);
        return;
      }
      if (error) {
        setChatError(error.message);
        return;
      }

      if (data) {
        const inserted = data as ChatMessage;
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]
        );
        const key =
          selectedRoom.type === "group" ? "group" : selectedRoom.peer.id;
        setLastPreviewByRoom((prev) => ({
          ...prev,
          [key]: { text: inserted.body, created_at: inserted.created_at },
        }));
      }

      setDraft("");
      setReplyTo(null);
      if (selectedRoom.type === "group") {
        markGroupRead();
      }
      textareaRef.current?.focus();
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(messageId: string) {
    const { error } = await supabaseRef.current.rpc(
      "soft_delete_chat_message",
      { p_message_id: messageId }
    );
    if (error) {
      setChatError(error.message);
      return;
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, is_deleted: true, body: "" } : m
      )
    );
  }

  const activePeer =
    selectedRoom.type === "direct" ? selectedRoom.peer : null;
  const activePeerOnline = activePeer
    ? onlineUserIds.has(activePeer.id)
    : false;
  const activePeerLastSeenIso = activePeer
    ? (lastSeenByUser[activePeer.id] ?? activePeer.last_seen_at ?? null)
    : null;
  const activePeerLastSeenLabel =
    activePeer && !activePeerOnline && nowMs > 0
      ? formatLastSeenID(activePeerLastSeenIso, nowMs)
      : null;
  const groupPreview = lastPreviewByRoom.group;

  return (
    <div className="space-y-4">
      {/* Header Judul */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold text-[#0F172A]">
              Chat &amp; Telepon
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-[11px] font-medium text-[#15803D]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
              {onlineCount} online
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#475569]">
            Komunikasi langsung &amp; panggilan suara antar semua akun Admin dan Sales.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {notifPermission !== "unsupported" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn(
                "h-9 px-2.5 text-xs",
                notifPermission === "granted" &&
                  "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
              )}
              onClick={() => void requestNotifPermission()}
              title={
                notifPermission === "granted"
                  ? "Notifikasi perangkat aktif (klik untuk kirim tes banner)"
                  : notifPermission === "denied"
                    ? "Izin notifikasi diblokir di pengaturan browser"
                    : "Aktifkan notifikasi di Windows / Android / iPhone (Home Screen)"
              }
            >
              {notifPermission === "granted" ? (
                <>
                  <Bell className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Notif OS Aktif
                </>
              ) : notifPermission === "denied" ? (
                <>
                  <BellOff className="h-3.5 w-3.5 text-[#BE123C]" strokeWidth={1.75} />
                  Notif Diblokir
                </>
              ) : (
                <>
                  <Bell className="h-3.5 w-3.5 text-[#0F766E]" strokeWidth={1.75} />
                  Aktifkan Notif
                </>
              )}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 px-2.5 text-xs"
            onClick={toggleSound}
            title={
              soundEnabled
                ? "Suara notifikasi & bell aktif (klik untuk senyapkan)"
                : "Suara disenyapkan (klik untuk aktifkan)"
            }
          >
            {soundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#0F766E]" strokeWidth={1.75} />
                Suara Aktif
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-[#64748B]" strokeWidth={1.75} />
                Suara Mati
              </>
            )}
          </Button>
          {soundEnabled && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 px-2.5 text-xs"
                onClick={() => {
                  callSounds.playMessageChime();
                  if (notifPermission === "granted") {
                    void showBrowserNotification({
                      title: "Tes Pesan Baru",
                      body: "Coba ketik balasan langsung dari kotak di bawah ini.",
                      tag: "test-message-notif",
                      url: isAdmin ? "/admin/chat" : "/chat",
                      vibrate: [100],
                      actions: [
                        {
                          action: "reply",
                          title: "Balas",
                          type: "text",
                          placeholder: "Tulis balasan cepat...",
                        },
                        { action: "open", title: "Buka Chat", type: "button" },
                      ],
                      data: { isTest: true },
                    }).then((res) => {
                      if (!res.ok) {
                        setChatError(
                          `Gagal mengirim notifikasi OS: ${res.reason ?? "tidak diketahui"}`
                        );
                      } else {
                        const msg = `Tes notifikasi pesan dikirim (${res.via === "sw" ? "Service Worker" : "Browser"}).`;
                        setChatNotice(msg);
                        window.setTimeout(() => {
                          setChatNotice((cur) => (cur === msg ? null : cur));
                        }, 4000);
                      }
                    });
                  }
                }}
                title="Tes suara & notifikasi pesan baru"
              >
                <BellRing className="h-3.5 w-3.5" strokeWidth={1.75} />
                Tes Pesan
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 px-2.5 text-xs"
                onClick={() => {
                  callSounds.playRingtonePreview();
                  if (notifPermission === "granted") {
                    void showBrowserNotification({
                      title: "Tes Panggilan Masuk",
                      body: "Notifikasi telepon masuk muncul seperti ini di perangkat Anda.",
                      tag: "test-call-notif",
                      url: isAdmin ? "/admin/chat" : "/chat",
                      requireInteraction: true,
                      vibrate: [380, 140, 380],
                      actions: [
                        { action: "accept-call", title: "Terima", type: "button" },
                        { action: "reject-call", title: "Tolak", type: "button" },
                      ],
                      data: { isTest: true },
                    }).then((res) => {
                      if (!res.ok) {
                        setChatError(
                          `Gagal mengirim notifikasi panggilan: ${res.reason ?? "tidak diketahui"}`
                        );
                      } else {
                        const msg = `Tes notifikasi panggilan dikirim (${res.via === "sw" ? "Service Worker" : "Browser"}).`;
                        setChatNotice(msg);
                        window.setTimeout(() => {
                          setChatNotice((cur) => (cur === msg ? null : cur));
                        }, 4000);
                      }
                    });
                  }
                }}
                title="Tes suara bell & notifikasi telepon masuk"
              >
                <Phone className="h-3.5 w-3.5" strokeWidth={1.75} />
                Tes Bell
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Peringatan jika migrasi SQL belum dijalankan */}
      {schemaMissing && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <div className="space-y-1">
            <p className="font-semibold">
              Tabel chat belum tersedia di database Supabase.
            </p>
            <p>
              Admin perlu menjalankan file migrasi{" "}
              <code className="rounded bg-white/80 px-1 py-0.5 font-mono text-[11px]">
                supabase/migrations/0010_messenger_and_calls.sql
              </code>{" "}
              di <strong>Supabase Dashboard → SQL Editor</strong>. Fitur telepon
              suara antar akun yang sedang online sudah tetap dapat diuji.
            </p>
          </div>
        </div>
      )}

      {/* Split Pane Messenger */}
      <div className="grid h-[calc(100vh-14.5rem)] min-h-[480px] max-h-[760px] grid-cols-1 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:grid-cols-[290px_minmax(0,1fr)] lg:grid-cols-[310px_minmax(0,1fr)]">
        {/* Sidebar Kontak */}
        <aside
          className={cn(
            "flex min-h-0 min-w-0 flex-col border-r border-[#E2E8F0] bg-white",
            mobileShowThread && "hidden md:flex"
          )}
        >
          <div className="space-y-2.5 border-b border-[#E2E8F0] p-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                strokeWidth={1.75}
              />
              <Input
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Cari nama akun..."
                className="h-9 pl-9 pr-8 text-xs"
              />
              {contactSearch && (
                <button
                  type="button"
                  onClick={() => setContactSearch("")}
                  aria-label="Hapus pencarian kontak"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              {(
                [
                  { key: "all", label: "Semua" },
                  { key: "admin", label: "Admin" },
                  { key: "user", label: "Sales" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRoleFilter(tab.key)}
                  className={cn(
                    "h-7 flex-1 rounded border text-[11px] font-medium transition-colors cursor-pointer",
                    roleFilter === tab.key
                      ? "border-[#0F172A] bg-[#0F172A] text-white"
                      : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
            {/* Ruang Grup Semua Tim */}
            <button
              type="button"
              onClick={() => openRoom({ type: "group" })}
              className={cn(
                "flex w-full items-center gap-3 px-3 py-3 text-left transition-colors cursor-pointer",
                selectedRoom.type === "group"
                  ? "bg-[#F0FDFA]"
                  : "hover:bg-[#F8FAFC]"
              )}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
                <Users className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-[#0F172A]">
                    Grup Semua Tim
                  </p>
                  {groupPreview && (
                    <span className="shrink-0 font-mono text-[10px] text-[#64748B] tabular-nums">
                      {formatTimeWIB(groupPreview.created_at).replace(" WIB", "")}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <p className="truncate text-xs text-[#64748B]">
                    {groupPreview
                      ? groupPreview.text
                      : `Admin & Sales (${contacts.length + 1} akun)`}
                  </p>
                  {groupUnread > 0 && (
                    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#BE123C] px-1.5 font-mono text-[10px] font-bold text-white tabular-nums">
                      {groupUnread > 99 ? "99+" : groupUnread}
                    </span>
                  )}
                </div>
              </div>
            </button>

            {/* Daftar Kontak Langsung */}
            {contactsLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#64748B]">
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                Memuat kontak...
              </div>
            ) : filteredContacts.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#64748B]">
                Tidak ada kontak yang sesuai.
              </div>
            ) : (
              filteredContacts.map((peer) => {
                const isSelected =
                  selectedRoom.type === "direct" &&
                  selectedRoom.peer.id === peer.id;
                const isOnline = onlineUserIds.has(peer.id);
                const unread = unreadBySender[peer.id] ?? 0;
                const preview = lastPreviewByRoom[peer.id];
                const peerLastSeenIso =
                  lastSeenByUser[peer.id] ?? peer.last_seen_at ?? null;
                const peerLastSeenLabel =
                  !isOnline && nowMs > 0
                    ? formatLastSeenID(peerLastSeenIso, nowMs)
                    : null;

                return (
                  <div
                    key={peer.id}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-2.5 transition-colors",
                      isSelected ? "bg-[#F0FDFA]" : "hover:bg-[#F8FAFC]"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => openRoom({ type: "direct", peer })}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                    >
                      <div className="relative shrink-0">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#0F172A]">
                          {getInitials(peer.full_name)}
                        </div>
                        <span
                          title={
                            isOnline
                              ? "Online"
                              : peerLastSeenLabel
                                ? `Offline · ${peerLastSeenLabel}`
                                : "Offline"
                          }
                          className={cn(
                            "absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white",
                            isOnline ? "bg-[#15803D]" : "bg-[#CBD5E1]"
                          )}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="truncate text-sm font-medium text-[#0F172A]">
                            {peer.full_name}
                          </p>
                          {preview && (
                            <span className="shrink-0 font-mono text-[10px] text-[#64748B] tabular-nums">
                              {formatTimeWIB(preview.created_at).replace(" WIB", "")}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1.5">
                          <p className="truncate text-xs text-[#64748B]">
                            {preview
                              ? preview.text
                              : isOnline
                                ? "Online"
                                : peerLastSeenLabel
                                  ? `Offline · ${peerLastSeenLabel}`
                                  : peer.role === "admin"
                                    ? "Admin"
                                    : "Sales"}
                          </p>
                          {unread > 0 ? (
                            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#BE123C] px-1.5 font-mono text-[10px] font-bold text-white tabular-nums">
                              {unread > 99 ? "99+" : unread}
                            </span>
                          ) : (
                            <Badge
                              variant={peer.role === "admin" ? "sales" : "neutral"}
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {peer.role === "admin" ? "Admin" : "Sales"}
                            </Badge>
                          )}
                        </div>
                        {preview && !isOnline && peerLastSeenLabel && (
                          <p className="mt-0.5 truncate text-[10px] text-[#94A3B8] tabular-nums">
                            Offline · {peerLastSeenLabel}
                          </p>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void startCall(peer)}
                      disabled={callState !== "idle"}
                      title={`Telepon ${peer.full_name}`}
                      aria-label={`Telepon ${peer.full_name}`}
                      className="pressable flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#0F766E] hover:bg-[#F0FDFA] disabled:opacity-40 cursor-pointer"
                    >
                      <Phone className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Area Percakapan */}
        <section
          className={cn(
            "flex min-h-0 min-w-0 flex-col overflow-hidden bg-[#F8FAFC]",
            !mobileShowThread && "hidden md:flex"
          )}
        >
          {/* Header Thread */}
          <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white px-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileShowThread(false)}
                aria-label="Kembali ke daftar kontak"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] md:hidden cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
              </button>

              {selectedRoom.type === "group" ? (
                <>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
                    <Users className="h-4 w-4" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <p className="truncate text-sm font-semibold text-[#0F172A]">
                      Grup Semua Tim
                    </p>
                    <p className="truncate text-[11px] text-[#64748B]">
                      {contacts.length + 1} anggota aktif · {onlineCount + 1} online
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="relative shrink-0">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#0F172A]">
                      {getInitials(selectedRoom.peer.full_name)}
                    </div>
                    <span
                      className={cn(
                        "absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white",
                        activePeerOnline ? "bg-[#15803D]" : "bg-[#CBD5E1]"
                      )}
                    />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <p className="truncate text-sm font-semibold text-[#0F172A]">
                      {selectedRoom.peer.full_name}
                    </p>
                    <p
                      className="truncate text-[11px] text-[#64748B] tabular-nums"
                      title={
                        !activePeerOnline && activePeerLastSeenIso
                          ? `Terakhir online: ${formatDateTimeWIB(activePeerLastSeenIso)}`
                          : undefined
                      }
                    >
                      {selectedRoom.peer.role === "admin" ? "Admin" : "Sales"} ·{" "}
                      {activePeerOnline ? (
                        <span className="font-medium text-[#15803D]">
                          Online
                        </span>
                      ) : activePeerLastSeenLabel ? (
                        <span>Offline · {activePeerLastSeenLabel}</span>
                      ) : (
                        "Offline"
                      )}
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => (msgSearchOpen ? closeMsgSearch() : openMsgSearch())}
                title={
                  msgSearchOpen
                    ? "Tutup pencarian pesan"
                    : selectedRoom.type === "group"
                      ? "Cari pesan di grup"
                      : "Cari pesan di obrolan ini"
                }
                aria-label={
                  msgSearchOpen
                    ? "Tutup pencarian pesan"
                    : "Cari pesan"
                }
                aria-pressed={msgSearchOpen}
                className={cn(
                  "pressable flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer",
                  msgSearchOpen
                    ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                    : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                )}
              >
                <Search className="h-4 w-4" strokeWidth={1.75} />
              </button>

              {activePeer && (
                <Button
                  type="button"
                  variant="sales"
                  size="sm"
                  className="h-9 shrink-0"
                  onClick={() => void startCall(activePeer)}
                  disabled={callState !== "idle"}
                >
                  <Phone className="h-4 w-4" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Telepon</span>
                </Button>
              )}
            </div>
          </header>

          {/* Bar Pencarian Pesan */}
          {msgSearchOpen && (
            <div
              role="search"
              aria-label="Cari pesan"
              className="flex shrink-0 items-center gap-1.5 border-b border-[#E2E8F0] bg-white px-3 py-2"
            >
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
                  strokeWidth={1.75}
                />
                <input
                  ref={msgSearchInputRef}
                  type="text"
                  value={msgSearchQuery}
                  onChange={(e) => {
                    setMsgSearchQuery(e.target.value);
                    setActiveMatchId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      closeMsgSearch();
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      if (e.shiftKey) jumpToNewerMatch();
                      else jumpToOlderMatch();
                    }
                  }}
                  placeholder={
                    selectedRoom.type === "group"
                      ? "Cari pesan atau pengirim di grup..."
                      : "Cari pesan di obrolan ini..."
                  }
                  className="h-9 w-full rounded-md border border-[#CBD5E1] bg-[#F8FAFC] pl-8 pr-7 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                />
                {msgSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setMsgSearchQuery("");
                      setActiveMatchId(null);
                      msgSearchInputRef.current?.focus();
                    }}
                    aria-label="Hapus kata kunci pencarian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </div>

              {normalizedMsgSearch && (
                <span
                  title={
                    messages.length >= 120
                      ? "Mencari di 120 pesan terbaru"
                      : undefined
                  }
                  className={cn(
                    "shrink-0 px-1 font-mono text-[11px] font-medium tabular-nums whitespace-nowrap",
                    searchMatches.length === 0
                      ? "text-[#BE123C]"
                      : "text-[#475569]"
                  )}
                >
                  {searchMatches.length === 0
                    ? "0 hasil"
                    : `${effectiveMatchIdx + 1} / ${searchMatches.length}`}
                </span>
              )}

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={jumpToOlderMatch}
                  disabled={searchMatches.length === 0}
                  title="Hasil sebelumnya (Enter)"
                  aria-label="Hasil sebelumnya"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={jumpToNewerMatch}
                  disabled={searchMatches.length === 0}
                  title="Hasil berikutnya (Shift+Enter)"
                  aria-label="Hasil berikutnya"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={closeMsgSearch}
                  title="Tutup pencarian (Esc)"
                  aria-label="Tutup pencarian"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          )}

          {/* Isi Pesan */}
          <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-3 sm:p-3.5 space-y-2.5">
            {loadingMessages ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-[#64748B]">
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                Memuat percakapan...
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-[#64748B]">
                <MessageSquare className="h-8 w-8 text-[#94A3B8]" strokeWidth={1.5} />
                <p className="font-medium text-[#475569]">Belum ada pesan</p>
                <p>
                  {selectedRoom.type === "group"
                    ? "Kirim pesan pertama ke semua anggota Admin & Sales."
                    : `Mulai obrolan atau telepon dengan ${selectedRoom.peer.full_name}.`}
                </p>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isOwn = msg.sender_id === currentUser.id;
                const sender = contactMap.get(msg.sender_id);
                const msgDate = toDateWIB(msg.created_at);
                const prevDate =
                  idx > 0 ? toDateWIB(messages[idx - 1].created_at) : null;
                const showDateDivider = msgDate !== prevDate;
                const replyTarget = msg.reply_to_id
                  ? messageMap.get(msg.reply_to_id)
                  : undefined;
                const isSearchMatch = msgSearchOpen && searchMatchSet.has(msg.id);
                const isActiveSearchMatch =
                  isSearchMatch && activeMatchMsgId === msg.id;

                // Kartu riwayat panggilan suara (menyesuaikan sudut pandang penelepon vs penerima)
                if (msg.message_type === "call" && !msg.is_deleted) {
                  const callMeta = parseCallMeta(msg.call_meta);
                  const display = getCallDisplay(callMeta, msg.body, isOwn);
                  const CallIcon =
                    display.icon === "missed"
                      ? PhoneMissed
                      : display.icon === "off"
                        ? PhoneOff
                        : display.icon === "outgoing"
                          ? PhoneOutgoing
                          : PhoneIncoming;
                  return (
                    <div
                      key={msg.id}
                      ref={(el) => {
                        if (el) msgNodeRefs.current.set(msg.id, el);
                        else msgNodeRefs.current.delete(msg.id);
                      }}
                    >
                      {showDateDivider && (
                        <div className="my-3 flex justify-center">
                          <span className="rounded border border-[#E2E8F0] bg-white px-2.5 py-0.5 text-[10px] font-medium text-[#64748B]">
                            {formatDateID(msgDate)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-center py-1">
                        <div
                          className={cn(
                            "flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-shadow",
                            display.tone === "danger"
                              ? "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]"
                              : display.tone === "neutral"
                                ? "border-[#CBD5E1] bg-[#F1F5F9] text-[#475569]"
                                : "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]",
                            isActiveSearchMatch &&
                              "ring-2 ring-amber-400 ring-offset-1"
                          )}
                        >
                          <CallIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                          <span className="font-medium">
                            {isSearchMatch
                              ? renderHighlightedText(
                                  display.label,
                                  msgSearchQuery,
                                  isActiveSearchMatch
                                )
                              : display.label}
                          </span>
                          <span className="font-mono text-[10px] opacity-80 tabular-nums">
                            {formatTimeWIB(msg.created_at)}
                          </span>
                          {activePeer && (
                            <button
                              type="button"
                              onClick={() => void startCall(activePeer)}
                              disabled={callState !== "idle"}
                              className="ml-1 rounded border border-current/30 bg-white px-2 py-0.5 text-[10px] font-semibold hover:opacity-80 disabled:opacity-40 cursor-pointer"
                            >
                              {display.actionLabel}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    ref={(el) => {
                      if (el) msgNodeRefs.current.set(msg.id, el);
                      else msgNodeRefs.current.delete(msg.id);
                    }}
                  >
                    {showDateDivider && (
                      <div className="my-3 flex justify-center">
                        <span className="rounded border border-[#E2E8F0] bg-white px-2.5 py-0.5 text-[10px] font-medium text-[#64748B]">
                          {formatDateID(msgDate)}
                        </span>
                      </div>
                    )}

                    <div
                      className={cn(
                        "group flex min-w-0 items-end gap-1.5",
                        isOwn ? "justify-end" : "justify-start"
                      )}
                    >
                      {!isOwn && (
                        <div className="mb-7 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-white text-[10px] font-semibold text-[#0F172A] md:mb-0">
                          {getInitials(sender?.full_name ?? "?")}
                        </div>
                      )}

                      <div
                        className={cn(
                          "flex min-w-0 flex-1 flex-col gap-1 md:flex-row md:items-end md:gap-1.5",
                          isOwn
                            ? "items-end md:flex-row-reverse md:justify-start"
                            : "items-start md:justify-start"
                        )}
                      >
                        <div
                          className={cn(
                            "min-w-0 max-w-[92%] overflow-hidden rounded-xl px-3 py-2 text-xs transition-shadow md:max-w-[72%]",
                            msg.is_deleted
                              ? "border border-[#E2E8F0] bg-[#F1F5F9] italic text-[#64748B]"
                              : isOwn
                                ? "bg-[#0F766E] text-white"
                                : "border border-[#E2E8F0] bg-white text-[#0F172A]",
                            isActiveSearchMatch &&
                              "ring-2 ring-amber-400 ring-offset-1"
                          )}
                        >
                          {!isOwn && selectedRoom.type === "group" && (
                            <p className="mb-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-[#0F766E]">
                              <span className="truncate">
                                {isSearchMatch
                                  ? renderHighlightedText(
                                      sender?.full_name ?? "Pengguna",
                                      msgSearchQuery,
                                      isActiveSearchMatch
                                    )
                                  : (sender?.full_name ?? "Pengguna")}
                              </span>
                              <span className="shrink-0 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1 py-0 text-[9px] font-medium text-[#475569]">
                                {sender?.role === "admin" ? "Admin" : "Sales"}
                              </span>
                            </p>
                          )}

                          {!msg.is_deleted && isForwardedMessage(msg.call_meta) && (
                            <p
                              className={cn(
                                "mb-1 flex items-center gap-1 text-[10px] italic",
                                isOwn ? "text-white/80" : "text-[#64748B]"
                              )}
                            >
                              <Forward className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              <span>Diteruskan</span>
                            </p>
                          )}

                          {replyTarget && !msg.is_deleted && (
                            <div
                              className={cn(
                                "mb-1.5 min-w-0 overflow-hidden rounded border-l-2 px-2 py-1 text-[10px]",
                                isOwn
                                  ? "border-white/60 bg-black/15 text-white/90"
                                  : "border-[#0F766E] bg-[#F8FAFC] text-[#475569]"
                              )}
                            >
                              <p className="truncate font-semibold">
                                {contactMap.get(replyTarget.sender_id)?.full_name ??
                                  "Pengguna"}
                              </p>
                              <p className="line-clamp-2 break-words [overflow-wrap:anywhere]">
                                {replyTarget.is_deleted
                                  ? "Pesan telah dihapus"
                                  : replyTarget.body}
                              </p>
                            </div>
                          )}

                          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                            {msg.is_deleted
                              ? "Pesan telah dihapus"
                              : isSearchMatch
                                ? renderHighlightedText(
                                    msg.body,
                                    msgSearchQuery,
                                    isActiveSearchMatch
                                  )
                                : msg.body}
                          </p>

                          <div
                            className={cn(
                              "mt-1 flex items-center justify-end gap-1 font-mono text-[10px] tabular-nums",
                              msg.is_deleted
                                ? "text-[#64748B]"
                                : isOwn
                                  ? "text-white/80"
                                  : "text-[#64748B]"
                            )}
                          >
                            <span title={formatDateTimeWIB(msg.created_at)}>
                              {formatTimeWIB(msg.created_at).replace(" WIB", "")}
                            </span>
                            {isOwn &&
                              selectedRoom.type === "direct" &&
                              !msg.is_deleted && (
                                <button
                                  type="button"
                                  onClick={() => setInfoMsg(msg)}
                                  title={
                                    msg.read_at
                                      ? `Dibaca: ${formatDateTimeWIB(msg.read_at)} (klik untuk detail)`
                                      : "Terkirim · Belum dibaca (klik untuk detail)"
                                  }
                                  aria-label="Lihat detail waktu baca"
                                  className="inline-flex items-center hover:opacity-100 cursor-pointer"
                                >
                                  {msg.read_at ? (
                                    <CheckCheck
                                      className="h-3.5 w-3.5"
                                      strokeWidth={2}
                                    />
                                  ) : (
                                    <Check
                                      className="h-3.5 w-3.5 opacity-80"
                                      strokeWidth={2}
                                    />
                                  )}
                                </button>
                              )}
                            {isOwn &&
                              selectedRoom.type === "group" &&
                              !msg.is_deleted && (() => {
                                const readerCount = (
                                  groupReadsByMsg[msg.id] ?? []
                                ).filter((r) => r.user_id !== msg.sender_id).length;
                                return (
                                  <button
                                    type="button"
                                    onClick={() => setInfoMsg(msg)}
                                    title={
                                      readerCount > 0
                                        ? `Dibaca oleh ${readerCount} anggota (klik untuk lihat daftar & waktu)`
                                        : "Belum ada yang membaca (klik untuk info)"
                                    }
                                    aria-label="Lihat siapa saja yang membaca pesan"
                                    className="inline-flex items-center gap-0.5 hover:opacity-100 cursor-pointer"
                                  >
                                    {readerCount > 0 ? (
                                      <>
                                        <CheckCheck
                                          className="h-3.5 w-3.5"
                                          strokeWidth={2}
                                        />
                                        <span className="text-[9px] font-semibold">
                                          {readerCount}
                                        </span>
                                      </>
                                    ) : (
                                      <Check
                                        className="h-3.5 w-3.5 opacity-80"
                                        strokeWidth={2}
                                      />
                                    )}
                                  </button>
                                );
                              })()}
                          </div>
                        </div>

                        {!msg.is_deleted && (
                          <div className="flex shrink-0 items-center gap-1 opacity-100 md:gap-0.5 md:opacity-0 md:transition-opacity md:group-hover:opacity-100">
                            {isOwn && (
                              <button
                                type="button"
                                onClick={() => setInfoMsg(msg)}
                                title="Info & status baca pesan"
                                aria-label="Info & status baca pesan"
                                className="flex h-6 w-6 items-center justify-center rounded border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F766E] md:h-7 md:w-7 cursor-pointer"
                              >
                                <Info className="h-3 w-3" strokeWidth={1.75} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setReplyTo(msg);
                                textareaRef.current?.focus();
                              }}
                              title="Balas pesan"
                              aria-label="Balas pesan"
                              className="flex h-6 w-6 items-center justify-center rounded border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F172A] md:h-7 md:w-7 cursor-pointer"
                            >
                              <Reply className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => openForwardDialog(msg)}
                              disabled={schemaMissing}
                              title="Teruskan pesan"
                              aria-label="Teruskan pesan"
                              className="flex h-6 w-6 items-center justify-center rounded border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F766E] disabled:opacity-40 md:h-7 md:w-7 cursor-pointer"
                            >
                              <Forward className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                            {(isOwn || isAdmin) && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteMessage(msg.id)}
                                title="Hapus pesan"
                                aria-label="Hapus pesan"
                                className="flex h-6 w-6 items-center justify-center rounded border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#BE123C] md:h-7 md:w-7 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <footer className="shrink-0 border-t border-[#E2E8F0] bg-white p-3">
            {chatNotice && (
              <div
                role="status"
                className="mb-2 flex items-center justify-between gap-2 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1.5 text-xs text-[#15803D]"
              >
                <span>{chatNotice}</span>
                <button
                  type="button"
                  onClick={() => setChatNotice(null)}
                  className="cursor-pointer"
                  aria-label="Tutup notifikasi"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {chatError && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-[#FECDD3] bg-[#FFF1F2] px-2.5 py-1.5 text-xs text-[#BE123C]">
                <span>{chatError}</span>
                <button
                  type="button"
                  onClick={() => setChatError(null)}
                  className="cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            )}

            {replyTo && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-[#99F6E4] bg-[#F0FDFA] px-2.5 py-1.5 text-xs">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold text-[#0F766E]">
                    Membalas{" "}
                    {contactMap.get(replyTo.sender_id)?.full_name ?? "Pengguna"}
                  </p>
                  <p className="truncate text-[#475569]">{replyTo.body}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  aria-label="Batalkan balasan"
                  className="shrink-0 text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            )}

            <div className="flex items-end gap-2">
              <ChatEmojiButton
                disabled={schemaMissing}
                onSelectEmoji={handleInsertEmoji}
              />
              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                disabled={schemaMissing}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={
                  schemaMissing
                    ? "Jalankan migrasi SQL 0010 terlebih dahulu..."
                    : selectedRoom.type === "group"
                      ? "Tulis pesan ke grup..."
                      : `Tulis pesan ke ${selectedRoom.peer.full_name}...`
                }
                className="max-h-[200px] min-h-11 flex-1 resize-none overflow-hidden rounded-md border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm leading-5 text-[#0F172A] break-words placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 disabled:bg-[#F1F5F9]"
              />
              <Button
                type="button"
                variant="sales"
                className="h-11 shrink-0 px-4"
                onClick={() => void handleSend()}
                disabled={sending || !draft.trim() || schemaMissing}
                aria-label="Kirim pesan"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                ) : (
                  <Send className="h-4 w-4" strokeWidth={1.75} />
                )}
                <span className="hidden sm:inline">Kirim</span>
              </Button>
            </div>
          </footer>
        </section>
      </div>

      {/* Modal Teruskan Pesan */}
      <Dialog
        open={forwardMsg !== null}
        onOpenChange={(open) => {
          if (!open && !forwarding) {
            setForwardMsg(null);
            setForwardError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Forward className="h-4 w-4 text-[#0F766E]" strokeWidth={1.75} />
              Teruskan Pesan
            </DialogTitle>
            <DialogDescription>
              Pilih satu atau lebih tujuan chat pribadi (Admin/Sales) maupun grup.
            </DialogDescription>
          </DialogHeader>

          {forwardMsg && (
            <div className="space-y-3">
              {/* Preview pesan yang akan diteruskan */}
              <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs">
                <p className="text-[10px] font-medium text-[#64748B]">
                  Isi pesan ({contactMap.get(forwardMsg.sender_id)?.full_name ?? "Pengguna"})
                </p>
                <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap break-words text-[#0F172A]">
                  {forwardMsg.body}
                </p>
              </div>

              {/* Pencarian & filter role */}
              <div className="space-y-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                    strokeWidth={1.75}
                  />
                  <Input
                    value={forwardSearch}
                    onChange={(e) => setForwardSearch(e.target.value)}
                    placeholder="Cari nama akun tujuan..."
                    className="h-9 pl-9 pr-8 text-xs"
                  />
                  {forwardSearch && (
                    <button
                      type="button"
                      onClick={() => setForwardSearch("")}
                      aria-label="Hapus pencarian tujuan"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {(
                    [
                      { key: "all", label: "Semua" },
                      { key: "admin", label: "Admin" },
                      { key: "user", label: "Sales" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setForwardRoleFilter(tab.key)}
                      className={cn(
                        "h-7 flex-1 rounded border text-[11px] font-medium transition-colors cursor-pointer",
                        forwardRoleFilter === tab.key
                          ? "border-[#0F172A] bg-[#0F172A] text-white"
                          : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]"
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Daftar pilihan tujuan */}
              <div className="max-h-64 overflow-y-auto rounded-md border border-[#E2E8F0] divide-y divide-[#E2E8F0]">
                {/* Opsi Grup Semua Tim */}
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[#F8FAFC]">
                  <input
                    type="checkbox"
                    checked={forwardGroupSelected}
                    onChange={(e) => setForwardGroupSelected(e.target.checked)}
                    className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                  />
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
                    <Users className="h-4 w-4" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#0F172A]">
                      Grup Semua Tim
                    </p>
                    <p className="truncate text-[11px] text-[#64748B]">
                      Admin &amp; Sales ({contacts.length + 1} akun)
                    </p>
                  </div>
                </label>

                {forwardFilteredContacts.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-[#64748B]">
                    Tidak ada kontak yang sesuai.
                  </p>
                ) : (
                  forwardFilteredContacts.map((peer) => {
                    const checked = forwardSelectedIds.has(peer.id);
                    const isOnline = onlineUserIds.has(peer.id);
                    return (
                      <label
                        key={peer.id}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 px-3 py-2 transition-colors",
                          checked ? "bg-[#F0FDFA]" : "hover:bg-[#F8FAFC]"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleForwardContact(peer.id)}
                          className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                        />
                        <div className="relative shrink-0">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-semibold text-[#0F172A]">
                            {getInitials(peer.full_name)}
                          </div>
                          <span
                            className={cn(
                              "absolute bottom-0 right-0 h-2 w-2 rounded-full border border-white",
                              isOnline ? "bg-[#15803D]" : "bg-[#CBD5E1]"
                            )}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[#0F172A]">
                            {peer.full_name}
                          </p>
                        </div>
                        <Badge
                          variant={peer.role === "admin" ? "sales" : "neutral"}
                          className="shrink-0 px-1.5 py-0 text-[10px]"
                        >
                          {peer.role === "admin" ? "Admin" : "Sales"}
                        </Badge>
                      </label>
                    );
                  })
                )}
              </div>

              {forwardError && (
                <p className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] px-2.5 py-1.5 text-xs text-[#BE123C]">
                  {forwardError}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#64748B] tabular-nums">
                  {forwardTargetCount > 0
                    ? `${forwardTargetCount} tujuan dipilih`
                    : "Belum ada tujuan dipilih"}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setForwardMsg(null)}
                    disabled={forwarding}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    variant="sales"
                    size="sm"
                    onClick={() => void handleConfirmForward()}
                    disabled={forwarding || forwardTargetCount === 0}
                  >
                    {forwarding ? (
                      <>
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          strokeWidth={1.75}
                        />
                        Meneruskan...
                      </>
                    ) : (
                      <>
                        <Forward className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Teruskan{forwardTargetCount > 0 ? ` (${forwardTargetCount})` : ""}
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Info Pesan (khusus pengirim: siapa saja yang membaca + tanggal, bulan, tahun, & jam WIB) */}
      <Dialog
        open={infoMsg !== null && infoMsg.sender_id === currentUser.id}
        onOpenChange={(open) => {
          if (!open) setInfoMsg(null);
        }}
      >
        <DialogContent className="max-w-md">
          {infoMsg && infoMsg.sender_id === currentUser.id && (() => {
            const liveMsg = messageMap.get(infoMsg.id) ?? infoMsg;
            const infoSender = contactMap.get(liveMsg.sender_id);
            const isGroupInfo = liveMsg.room_type === "group";
            const rawReads = isGroupInfo
              ? (groupReadsByMsg[liveMsg.id] ?? []).filter(
                  (r) => r.user_id !== liveMsg.sender_id
                )
              : [];
            const sortedReads = [...rawReads].sort(
              (a, b) =>
                new Date(b.read_at).getTime() - new Date(a.read_at).getTime()
            );
            const readUserIds = new Set(sortedReads.map((r) => r.user_id));
            const allGroupMembers = [
              {
                id: currentUser.id,
                full_name: currentUser.full_name,
                role: currentUser.role,
              },
              ...contacts,
            ].filter((m) => m.id !== liveMsg.sender_id);
            const unreadMembers = allGroupMembers
              .filter((m) => !readUserIds.has(m.id))
              .sort((a, b) => a.full_name.localeCompare(b.full_name));

            const dmRecipient =
              !isGroupInfo && liveMsg.recipient_id
                ? contactMap.get(liveMsg.recipient_id)
                : null;

            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <Info className="h-4 w-4 text-[#0F766E]" strokeWidth={1.75} />
                    Info Pesan
                  </DialogTitle>
                  <DialogDescription className="tabular-nums">
                    {isGroupInfo
                      ? "Daftar anggota Grup Semua Tim yang sudah & belum membaca pesan."
                      : "Detail waktu pengiriman dan waktu pesan dilihat."}
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-3 text-xs">
                  {/* Preview Pesan */}
                  <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#64748B]">
                      <span className="font-semibold text-[#0F172A]">
                        {infoSender?.full_name ?? "Pengguna"}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatDateTimeWIB(liveMsg.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-[#0F172A]">
                      {liveMsg.is_deleted ? "Pesan telah dihapus" : liveMsg.body}
                    </p>
                  </div>

                  {/* Detail untuk Chat Pribadi (DM) */}
                  {!isGroupInfo && (
                    <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-white p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[#64748B]">Dikirim</span>
                        <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                          {formatDateTimeWIB(liveMsg.created_at)}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2 border-t border-[#E2E8F0] pt-2">
                        <span className="flex items-center gap-1 text-[#64748B]">
                          {liveMsg.read_at ? (
                            <CheckCheck
                              className="h-3.5 w-3.5 text-[#0F766E]"
                              strokeWidth={2}
                            />
                          ) : (
                            <Check
                              className="h-3.5 w-3.5 text-[#64748B]"
                              strokeWidth={2}
                            />
                          )}
                          {liveMsg.sender_id === currentUser.id
                            ? "Terakhir dilihat"
                            : "Anda baca pada"}
                        </span>
                        <div className="text-right">
                          {liveMsg.read_at ? (
                            <>
                              <p className="font-mono font-medium text-[#15803D] tabular-nums">
                                {formatDateTimeWIB(liveMsg.read_at)}
                              </p>
                              {nowMs > 0 && (
                                <p className="text-[10px] text-[#64748B]">
                                  {formatLastSeenID(liveMsg.read_at, nowMs)}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="font-medium text-[#64748B]">
                              Belum dibaca
                              {dmRecipient ? ` oleh ${dmRecipient.full_name}` : ""}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Detail untuk Grup Semua Tim */}
                  {isGroupInfo && readsSchemaMissing && (
                    <div className="flex items-start gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[#92400E]">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        strokeWidth={1.75}
                      />
                      <p>
                        Tabel pencatatan pembaca grup belum aktif. Admin perlu menjalankan file migrasi{" "}
                        <code className="rounded bg-white/80 px-1 py-0.5 font-mono text-[10px]">
                          supabase/migrations/0012_chat_message_reads.sql
                        </code>{" "}
                        di <strong>Supabase Dashboard → SQL Editor</strong>.
                      </p>
                    </div>
                  )}

                  {isGroupInfo && !readsSchemaMissing && (
                    <div className="max-h-72 space-y-3 overflow-y-auto pr-0.5">
                      <div>
                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D]">
                          <CheckCheck className="h-3.5 w-3.5" strokeWidth={2} />
                          Dibaca oleh ({sortedReads.length})
                        </p>
                        {sortedReads.length === 0 ? (
                          <p className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-center text-[11px] text-[#64748B]">
                            Belum ada anggota lain yang membaca pesan ini.
                          </p>
                        ) : (
                          <ul className="divide-y divide-[#E2E8F0] rounded-md border border-[#E2E8F0] bg-white">
                            {sortedReads.map((item) => {
                              const reader = contactMap.get(item.user_id);
                              return (
                                <li
                                  key={item.user_id}
                                  className="flex items-center justify-between gap-2 px-3 py-2"
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-semibold text-[#0F172A]">
                                      {getInitials(reader?.full_name ?? "?")}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="truncate font-medium text-[#0F172A]">
                                        {reader?.full_name ?? "Pengguna"}
                                      </p>
                                      <p className="text-[10px] text-[#64748B]">
                                        {reader?.role === "admin"
                                          ? "Admin"
                                          : "Sales"}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="shrink-0 text-right">
                                    <p className="font-mono text-[10px] font-medium text-[#0F172A] tabular-nums">
                                      {formatDateTimeWIB(item.read_at)}
                                    </p>
                                    {nowMs > 0 && (
                                      <p className="text-[10px] text-[#64748B]">
                                        {formatLastSeenID(item.read_at, nowMs)}
                                      </p>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>

                      <div>
                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#64748B]">
                          <Check className="h-3.5 w-3.5" strokeWidth={2} />
                          Belum membaca ({unreadMembers.length})
                        </p>
                        {unreadMembers.length === 0 ? (
                          <p className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-center text-[11px] font-medium text-[#15803D]">
                            Semua anggota sudah membaca pesan ini.
                          </p>
                        ) : (
                          <ul className="divide-y divide-[#E2E8F0] rounded-md border border-[#E2E8F0] bg-white">
                            {unreadMembers.map((member) => (
                              <li
                                key={member.id}
                                className="flex items-center justify-between gap-2 px-3 py-1.5"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-[9px] font-semibold text-[#475569]">
                                    {getInitials(member.full_name)}
                                  </div>
                                  <span className="truncate text-[#475569]">
                                    {member.full_name}
                                  </span>
                                </div>
                                <Badge
                                  variant={
                                    member.role === "admin"
                                      ? "sales"
                                      : "neutral"
                                  }
                                  className="px-1.5 py-0 text-[9px]"
                                >
                                  {member.role === "admin" ? "Admin" : "Sales"}
                                </Badge>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
