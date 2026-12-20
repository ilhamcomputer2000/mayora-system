import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

export function HEAD() {
  return new NextResponse(null, { status: 204, headers: NO_CACHE_HEADERS });
}

export function GET() {
  return new NextResponse(null, { status: 204, headers: NO_CACHE_HEADERS });
}
