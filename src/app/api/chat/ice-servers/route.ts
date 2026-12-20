import { NextResponse } from "next/server";
import { getApiAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_STUN_SERVERS: IceServerEntry[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export async function GET() {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const iceServers: IceServerEntry[] = [...DEFAULT_STUN_SERVERS];
  const turnUrl = process.env.TURN_URL?.trim();
  const turnUrlTls = process.env.TURN_URL_TLS?.trim();
  const turnUsername = process.env.TURN_USERNAME?.trim();
  const turnCredential = process.env.TURN_CREDENTIAL?.trim();

  const turnUrls = [turnUrl, turnUrlTls].filter((u): u is string => Boolean(u));
  const turnConfigured = Boolean(
    turnUrls.length > 0 && turnUsername && turnCredential
  );

  if (turnConfigured) {
    iceServers.push({
      urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
      username: turnUsername,
      credential: turnCredential,
    });
  }

  return NextResponse.json({
    iceServers,
    turnConfigured,
  });
}
