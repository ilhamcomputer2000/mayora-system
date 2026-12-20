export interface ClientDeviceHints {
  brand?: string | null;
  model?: string | null;
  platform?: string | null;
  platformVersion?: string | null;
  browser?: string | null;
  browserVersion?: string | null;
  mobile?: boolean | null;
  screen?: string | null;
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
  user_agent: string | null;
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

  return parsed;
}
