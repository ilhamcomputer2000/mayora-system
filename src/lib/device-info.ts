export interface ClientDeviceHints {
  brand?: string | null;
  model?: string | null;
  platform?: string | null;
  platformVersion?: string | null;
  browser?: string | null;
  browserVersion?: string | null;
  mobile?: boolean | null;
  screen?: string | null;
  dpr?: number | null;
}

export interface ParsedDeviceInfo {
  device_type: "Mobile" | "Tablet" | "Desktop" | "Bot" | "Tidak diketahui";
  device_brand: string | null;
  device_model: string | null;
  os_name: string | null;
  os_version: string | null;
  browser_name: string | null;
  browser_version: string | null;
  screen: string | null;
  dpr: number | null;
  user_agent: string | null;
}

const IPHONE_SCREEN_ESTIMATES: Record<
  string,
  { dpr2?: string; dpr3?: string; fallback: string }
> = {
  "320x568": {
    dpr2: "iPhone 5/5S/5C/SE (1st)",
    fallback: "iPhone 5/5S/5C/SE (1st)",
  },
  "375x667": {
    dpr2: "iPhone 6/6S/7/8/SE (2nd/3rd)",
    fallback: "iPhone 6/6S/7/8/SE (2nd/3rd)",
  },
  "414x736": {
    dpr3: "iPhone 6+/6S+/7+/8+",
    fallback: "iPhone 6+/6S+/7+/8+",
  },
  "360x780": {
    dpr3: "iPhone 12 mini / 13 mini",
    fallback: "iPhone 12 mini / 13 mini",
  },
  "375x812": {
    dpr3: "iPhone X / XS / 11 Pro / 12 mini / 13 mini",
    fallback: "iPhone X / XS / 11 Pro / 12 mini / 13 mini",
  },
  "414x896": {
    dpr2: "iPhone XR / 11",
    dpr3: "iPhone XS Max / 11 Pro Max",
    fallback: "iPhone XR / 11 / XS Max / 11 Pro Max",
  },
  "390x844": {
    dpr3: "iPhone 12 / 12 Pro / 13 / 13 Pro / 14 / 16e",
    fallback: "iPhone 12 / 12 Pro / 13 / 13 Pro / 14 / 16e",
  },
  "428x926": {
    dpr3: "iPhone 12 Pro Max / 13 Pro Max / 14 Plus",
    fallback: "iPhone 12 Pro Max / 13 Pro Max / 14 Plus",
  },
  "393x852": {
    dpr3: "iPhone 14 Pro / 15 / 15 Pro / 16",
    fallback: "iPhone 14 Pro / 15 / 15 Pro / 16",
  },
  "430x932": {
    dpr3: "iPhone 14 Pro Max / 15 Plus / 15 Pro Max / 16 Plus",
    fallback: "iPhone 14 Pro Max / 15 Plus / 15 Pro Max / 16 Plus",
  },
  "402x874": {
    dpr3: "iPhone 16 Pro / 17 / 17 Pro",
    fallback: "iPhone 16 Pro / 17 / 17 Pro",
  },
  "440x956": {
    dpr3: "iPhone 16 Pro Max / 17 Pro Max",
    fallback: "iPhone 16 Pro Max / 17 Pro Max",
  },
};

const IPAD_SCREEN_ESTIMATES: Record<string, string> = {
  "744x1133": "iPad mini (6th/7th)",
  "768x1024": "iPad / iPad mini / iPad Air",
  "810x1080": "iPad (7th-9th)",
  "820x1180": "iPad (10th/11th) / iPad Air (4th+)",
  "834x1112": 'iPad Pro 10.5" / iPad Air (3rd)',
  "834x1194": 'iPad Pro 11"',
  "834x1210": 'iPad Pro 11" (M4/M5)',
  "1024x1366": 'iPad Pro 12.9" / iPad Air 13"',
  "1032x1376": 'iPad Pro 13" (M4/M5)',
};

function normalizeScreenKey(screen: string | null | undefined): string | null {
  if (!screen) return null;
  const match = screen.trim().match(/^(\d{2,5})x(\d{2,5})$/i);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
  return a <= b ? `${a}x${b}` : `${b}x${a}`;
}

export function estimateAppleDeviceModel(
  model: string | null | undefined,
  screen: string | null | undefined,
  dpr?: number | null
): string | null {
  if (!model) return null;
  const trimmed = model.trim();
  const key = normalizeScreenKey(screen);
  if (!key) return trimmed;

  if (/^iPhone$/i.test(trimmed)) {
    const entry = IPHONE_SCREEN_ESTIMATES[key];
    if (!entry) return trimmed;
    const roundedDpr =
      typeof dpr === "number" && Number.isFinite(dpr) ? Math.round(dpr) : null;
    const guessed =
      roundedDpr === 2 && entry.dpr2
        ? entry.dpr2
        : roundedDpr === 3 && entry.dpr3
          ? entry.dpr3
          : entry.fallback;
    return `iPhone (est. ${guessed.replace(/^iPhone\s+/i, "")})`;
  }

  if (/^iPad$/i.test(trimmed)) {
    const guessed = IPAD_SCREEN_ESTIMATES[key];
    if (!guessed) return trimmed;
    return `iPad (est. ${guessed.replace(/^iPad\s+/i, "")})`;
  }

  return trimmed;
}

export function formatDeviceLabel(
  brand: string | null | undefined,
  model: string | null | undefined,
  screen?: string | null,
  dpr?: number | null
): string | null {
  const b = brand?.trim() || "";
  const resolvedModel = estimateAppleDeviceModel(model, screen, dpr) ?? "";
  if (!b && !resolvedModel) return null;
  if (!b) return resolvedModel;
  if (!resolvedModel) return b;
  if (resolvedModel.toLowerCase().startsWith(b.toLowerCase())) {
    return resolvedModel;
  }
  return `${b} ${resolvedModel}`;
}

function cleanHeader(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.replace(/^"+|"+$/g, "").trim();
  return cleaned || null;
}

function safeDecodeGeo(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value).trim() || null;
  } catch {
    return value.trim() || null;
  }
}

export function extractIpAddress(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  return null;
}

export function extractApproxLocation(headers: Headers): {
  city: string | null;
  region: string | null;
  country: string | null;
  label: string | null;
} {
  const city =
    safeDecodeGeo(headers.get("x-vercel-ip-city")) ??
    safeDecodeGeo(headers.get("cf-ipcity"));
  const region = safeDecodeGeo(headers.get("x-vercel-ip-country-region"));
  const country =
    safeDecodeGeo(headers.get("x-vercel-ip-country")) ??
    safeDecodeGeo(headers.get("cf-ipcountry"));

  const parts = [city, region, country].filter((p): p is string => Boolean(p));
  return {
    city,
    region,
    country,
    label: parts.length > 0 ? parts.join(", ") : null,
  };
}

export interface ReverseGeocodedLocation {
  label: string | null;
  fullAddress: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
}

interface NominatimReverseResponse {
  display_name?: string;
  address?: {
    road?: string;
    neighbourhood?: string;
    suburb?: string;
    village?: string;
    city_district?: string;
    municipality?: string;
    city?: string;
    town?: string;
    county?: string;
    state?: string;
    country_code?: string;
    country?: string;
  };
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<ReverseGeocodedLocation> {
  const safeLat = Number(lat.toFixed(6));
  const safeLng = Number(lng.toFixed(6));
  const coordLabel = `GPS (${safeLat}, ${safeLng})`;

  try {
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(safeLat));
    url.searchParams.set("lon", String(safeLng));
    url.searchParams.set("zoom", "18");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("accept-language", "id");

    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": "MayoraFieldOps/1.0 (+https://mayora-system.vercel.app)",
      },
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        label: coordLabel,
        fullAddress: null,
        city: null,
        region: null,
        country: null,
      };
    }

    const data = (await res.json()) as NominatimReverseResponse;
    const addr = data.address;
    const district =
      addr?.city_district ?? addr?.suburb ?? addr?.village ?? addr?.municipality ?? null;
    const city = addr?.city ?? addr?.town ?? addr?.county ?? null;
    const region = addr?.state ?? null;
    const country = addr?.country_code
      ? addr.country_code.toUpperCase()
      : (addr?.country ?? null);

    const shortParts = [district, city, region].filter(
      (part, idx, arr): part is string =>
        Boolean(part) && arr.indexOf(part) === idx
    );

    return {
      label: shortParts.length > 0 ? shortParts.join(", ") : coordLabel,
      fullAddress: data.display_name?.trim() || null,
      city,
      region,
      country,
    };
  } catch {
    return {
      label: coordLabel,
      fullAddress: null,
      city: null,
      region: null,
      country: null,
    };
  }
}

function inferBrandFromModel(model: string | null): string | null {
  if (!model) return null;
  const m = model.toUpperCase();
  if (/^SM-|^GT-|^SCH-|^SAMSUNG/.test(m)) return "Samsung";
  if (/^IPHONE|^IPAD|^MACINTOSH|^MAC\b/.test(m)) return "Apple";
  if (/^REDMI|^MI\b|^POCO|^M20|^M21|^2[1-5]\d{2}/.test(m)) return "Xiaomi";
  if (/^CPH\d|^OPPO|^PBFM|^PBAM/.test(m)) return "OPPO";
  if (/^RMX\d|^REALME/.test(m)) return "Realme";
  if (/^V\d{4}|^VIVO|^PD\d{4}/.test(m)) return "Vivo";
  if (/^TECNO|^LH\d|^KJ\d|^KL\d/.test(m)) return "Tecno";
  if (/^INFINIX|^X6\d{2}|^X7\d{2}/.test(m)) return "Infinix";
  if (/^ASUS|^ROG|^ZENFONE|^ZS\d/.test(m)) return "Asus";
  if (/^PIXEL/.test(m)) return "Google";
  if (/^HUAWEI|^ELS-|^ANA-|^VOG-/.test(m)) return "Huawei";
  if (/^NOKIA/.test(m)) return "Nokia";
  if (/^LENOVO|^TB-/.test(m)) return "Lenovo";
  if (/^MOTO/.test(m)) return "Motorola";
  return null;
}

function normalizeWindowsVersion(rawPlatformVersion: string | null): string | null {
  if (!rawPlatformVersion) return null;
  const major = Number(rawPlatformVersion.split(".")[0]);
  if (!Number.isFinite(major)) return rawPlatformVersion;
  // Spesifikasi Chromium Client Hints: major >= 13 = Windows 11
  if (major >= 13) return "11";
  if (major >= 1) return "10";
  return rawPlatformVersion;
}

function parseUserAgentString(ua: string): ParsedDeviceInfo {
  const lower = ua.toLowerCase();

  // Device type
  let deviceType: ParsedDeviceInfo["device_type"] = "Desktop";
  if (/bot|crawl|spider|slurp/.test(lower)) {
    deviceType = "Bot";
  } else if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) {
    deviceType = "Tablet";
  } else if (
    /mobile|iphone|ipod|android.*mobile|blackberry|iemobile|opera mini|windows phone/i.test(
      ua
    )
  ) {
    deviceType = "Mobile";
  }

  // OS & OS Version
  let osName: string | null = null;
  let osVersion: string | null = null;

  const androidMatch = ua.match(/Android\s+([0-9.]+)/i);
  const iosMatch = ua.match(/(?:iPhone|iPad|iPod).*?OS\s+([0-9_]+)/i);
  const winMatch = ua.match(/Windows NT\s+([0-9.]+)/i);
  const macMatch = ua.match(/Mac OS X\s+([0-9_.]+)/i);
  const crosMatch = ua.match(/CrOS\s+\S+\s+([0-9.]+)/i);

  if (androidMatch) {
    osName = "Android";
    osVersion = androidMatch[1];
  } else if (iosMatch) {
    osName = /iPad/i.test(ua) ? "iPadOS" : "iOS";
    osVersion = iosMatch[1].replace(/_/g, ".");
  } else if (winMatch) {
    osName = "Windows";
    const nt = winMatch[1];
    if (nt === "10.0") osVersion = "10/11";
    else if (nt === "6.3") osVersion = "8.1";
    else if (nt === "6.2") osVersion = "8";
    else if (nt === "6.1") osVersion = "7";
    else osVersion = nt;
  } else if (macMatch) {
    osName = "macOS";
    osVersion = macMatch[1].replace(/_/g, ".");
  } else if (crosMatch) {
    osName = "ChromeOS";
    osVersion = crosMatch[1];
  } else if (/Linux/i.test(ua)) {
    osName = "Linux";
  }

  // Device Brand & Model
  let brand: string | null = null;
  let model: string | null = null;

  if (/iPhone/i.test(ua)) {
    brand = "Apple";
    model = "iPhone";
  } else if (/iPad/i.test(ua)) {
    brand = "Apple";
    model = "iPad";
  } else if (/iPod/i.test(ua)) {
    brand = "Apple";
    model = "iPod";
  } else if (/Macintosh/i.test(ua)) {
    brand = "Apple";
    model = "Mac";
  } else if (androidMatch) {
    const buildMatch = ua.match(/Android\s+[0-9.]+;\s*([^;)]+?)\s*(?:Build\/|\))/i);
    if (buildMatch) {
      const candidate = buildMatch[1].trim();
      if (candidate && candidate.toUpperCase() !== "K") {
        model = candidate;
        brand = inferBrandFromModel(candidate);
      }
    }
  } else if (/Windows/i.test(ua)) {
    model = "PC Windows";
  }

  // Browser & Version (urutan penting karena Edge/Opera/Samsung juga memuat "Chrome")
  let browserName: string | null = null;
  let browserVersion: string | null = null;

  const browserPatterns: Array<[string, RegExp]> = [
    ["Microsoft Edge", /EdgA?\/([0-9.]+)/i],
    ["Samsung Internet", /SamsungBrowser\/([0-9.]+)/i],
    ["Opera", /(?:OPR|Opera)\/([0-9.]+)/i],
    ["Firefox", /(?:Firefox|FxiOS)\/([0-9.]+)/i],
    ["UC Browser", /UCBrowser\/([0-9.]+)/i],
    ["MIUI Browser", /MiuiBrowser\/([0-9.]+)/i],
    ["Chrome", /(?:Chrome|CriOS)\/([0-9.]+)/i],
    ["Safari", /Version\/([0-9.]+).*Safari/i],
  ];

  for (const [name, regex] of browserPatterns) {
    const match = ua.match(regex);
    if (match) {
      browserName = name;
      browserVersion = match[1]?.split(".").slice(0, 2).join(".") ?? match[1];
      break;
    }
  }

  return {
    device_type: deviceType,
    device_brand: brand,
    device_model: model,
    os_name: osName,
    os_version: osVersion,
    browser_name: browserName,
    browser_version: browserVersion,
    screen: null,
    dpr: null,
    user_agent: ua,
  };
}

export function resolveDeviceInfo(
  headers: Headers,
  clientHints?: ClientDeviceHints | null
): ParsedDeviceInfo {
  const ua = headers.get("user-agent") ?? "";
  const parsed = ua
    ? parseUserAgentString(ua)
    : {
        device_type: "Tidak diketahui" as const,
        device_brand: null,
        device_model: null,
        os_name: null,
        os_version: null,
        browser_name: null,
        browser_version: null,
        screen: null,
        dpr: null,
        user_agent: null,
      };

  const chModel = cleanHeader(clientHints?.model ?? headers.get("sec-ch-ua-model"));
  const chPlatform = cleanHeader(
    clientHints?.platform ?? headers.get("sec-ch-ua-platform")
  );
  const chPlatformVersion = cleanHeader(
    clientHints?.platformVersion ?? headers.get("sec-ch-ua-platform-version")
  );
  const chMobile =
    clientHints?.mobile ??
    (headers.get("sec-ch-ua-mobile") === "?1"
      ? true
      : headers.get("sec-ch-ua-mobile") === "?0"
        ? false
        : null);

  if (chPlatform) {
    if (/windows/i.test(chPlatform)) {
      parsed.os_name = "Windows";
      const winVer = normalizeWindowsVersion(chPlatformVersion);
      if (winVer) parsed.os_version = winVer;
    } else if (/android/i.test(chPlatform)) {
      parsed.os_name = "Android";
      if (chPlatformVersion) {
        parsed.os_version = chPlatformVersion.replace(/\.0\.0$/, "");
      }
    } else if (/mac/i.test(chPlatform)) {
      parsed.os_name = "macOS";
      if (chPlatformVersion) parsed.os_version = chPlatformVersion;
    } else if (/ios/i.test(chPlatform)) {
      parsed.os_name = "iOS";
      if (chPlatformVersion) parsed.os_version = chPlatformVersion;
    } else {
      parsed.os_name = chPlatform;
      if (chPlatformVersion) parsed.os_version = chPlatformVersion;
    }
  }

  if (chModel) {
    parsed.device_model = chModel;
    const inferred = inferBrandFromModel(chModel);
    if (inferred) parsed.device_brand = inferred;
  }

  if (clientHints?.brand) {
    parsed.device_brand = clientHints.brand.trim() || parsed.device_brand;
  }

  if (clientHints?.browser) {
    parsed.browser_name = clientHints.browser.trim();
    if (clientHints.browserVersion) {
      parsed.browser_version = clientHints.browserVersion
        .split(".")
        .slice(0, 2)
        .join(".");
    }
  }

  if (chMobile === true && parsed.device_type === "Desktop") {
    parsed.device_type = "Mobile";
  }

  if (clientHints?.screen) {
    parsed.screen = clientHints.screen.trim();
  }

  if (
    typeof clientHints?.dpr === "number" &&
    Number.isFinite(clientHints.dpr) &&
    clientHints.dpr > 0
  ) {
    parsed.dpr = Math.round(clientHints.dpr * 100) / 100;
  }

  if (parsed.device_brand === "Apple" && parsed.device_model) {
    const estimated = estimateAppleDeviceModel(
      parsed.device_model,
      parsed.screen,
      parsed.dpr
    );
    if (estimated) parsed.device_model = estimated;
  }

  return parsed;
}
