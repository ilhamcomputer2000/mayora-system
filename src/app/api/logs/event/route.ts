import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiAuth } from "@/lib/auth";
import {
  extractApproxLocation,
  extractIpAddress,
  resolveDeviceInfo,
} from "@/lib/device-info";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";

const eventSchema = z.object({
  event: z.enum([
    "USER_LOGIN",
    "USER_LOGOUT",
    "USER_LOGOUT_TIMEOUT",
    "SUBMIT_TRX",
  ]),
  meta: z
    .record(
      z.string().max(40),
      z.union([z.string().max(200), z.number(), z.boolean(), z.null()])
    )
    .nullable()
    .optional(),
  deviceHints: z
    .object({
      brand: z.string().max(60).nullable().optional(),
      model: z.string().max(100).nullable().optional(),
      platform: z.string().max(60).nullable().optional(),
      platformVersion: z.string().max(60).nullable().optional(),
      browser: z.string().max(60).nullable().optional(),
      browserVersion: z.string().max(40).nullable().optional(),
      mobile: z.boolean().nullable().optional(),
      screen: z.string().max(32).nullable().optional(),
      dpr: z.number().min(0.5).max(10).nullable().optional(),
    })
    .nullable()
    .optional(),
});

export async function POST(request: Request) {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = eventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data log tidak valid." },
      { status: 400 }
    );
  }

  const ip = extractIpAddress(request.headers);
  const location = extractApproxLocation(request.headers);
  const device = resolveDeviceInfo(request.headers, parsed.data.deviceHints);

  const afterData: Record<string, Json> = {
    full_name: auth.ctx.profile.full_name,
    email: auth.ctx.email,
    role: auth.ctx.profile.role,
    ip,
    location: location.label,
    location_city: location.city,
    location_region: location.region,
    location_country: location.country,
    device_type: device.device_type,
    device_brand: device.device_brand,
    device_model: device.device_model,
    os_name: device.os_name,
    os_version: device.os_version,
    browser_name: device.browser_name,
    browser_version: device.browser_version,
    screen: device.screen,
    device_dpr: device.dpr,
    user_agent: device.user_agent,
  };

  if (parsed.data.meta) {
    afterData.meta = parsed.data.meta as Json;
  }

  const entityType =
    parsed.data.event === "SUBMIT_TRX" ? "transactions" : "auth";

  try {
    const adminClient = createAdminClient();
    const { error } = await adminClient.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: parsed.data.event,
      entity_type: entityType,
      entity_id: auth.ctx.userId,
      before_data: null,
      after_data: afterData,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Insert activity log error:", err);
    return NextResponse.json(
      { error: "Gagal mencatat log aktivitas." },
      { status: 500 }
    );
  }
}
