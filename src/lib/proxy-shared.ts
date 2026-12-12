export type UserAgentMode = "desktop" | "mobile";

export type ProxySettings = {
  scripts: boolean;
  images: boolean;
  cache: boolean;
  referrer: boolean;
  userAgent: UserAgentMode;
  timeout: number;
};

export type ProxyMode = "document" | "asset";

export type HistoryEntry = {
  id: string;
  url: string;
  finalUrl: string;
  title: string;
  status: number;
  durationMs: number;
  bytes: number;
  contentType: string;
  favorite: boolean;
  createdAt: string;
};

export const DEFAULT_SETTINGS: ProxySettings = {
  scripts: false,
  images: true,
  cache: true,
  referrer: false,
  userAgent: "desktop",
  timeout: 15,
};

const OPTION_KEYS = ["__url", "__mode", "__js", "__img", "__cache", "__ref", "__ua", "__timeout"] as const;

function boolParam(params: URLSearchParams, key: string, fallback: boolean) {
  const value = params.get(key) ?? params.get(`__${key}`);
  if (value === null) return fallback;
  return value === "1" || value === "true";
}

export function normalizeTarget(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error("Enter a destination first.");

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withProtocol);
  } catch {
    throw new Error("That is not a valid web address.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS destinations are supported.");
  }
  if (url.username || url.password) {
    throw new Error("Addresses containing credentials are not supported.");
  }
  url.hash = "";
  return url.toString();
}

export function settingsFromParams(params: URLSearchParams): ProxySettings {
  const timeoutValue = Number(params.get("timeout") ?? params.get("__timeout"));
  const agent = params.get("ua") ?? params.get("__ua");
  return {
    scripts: boolParam(params, "js", DEFAULT_SETTINGS.scripts),
    images: boolParam(params, "img", DEFAULT_SETTINGS.images),
    cache: boolParam(params, "cache", DEFAULT_SETTINGS.cache),
    referrer: boolParam(params, "ref", DEFAULT_SETTINGS.referrer),
    userAgent: agent === "mobile" ? "mobile" : "desktop",
    timeout: [8, 15, 30].includes(timeoutValue) ? timeoutValue : DEFAULT_SETTINGS.timeout,
  };
}

function appendSettings(params: URLSearchParams, settings: ProxySettings, prefixed = false) {
  const prefix = prefixed ? "__" : "";
  params.set(`${prefix}js`, settings.scripts ? "1" : "0");
  params.set(`${prefix}img`, settings.images ? "1" : "0");
  params.set(`${prefix}cache`, settings.cache ? "1" : "0");
  params.set(`${prefix}ref`, settings.referrer ? "1" : "0");
  params.set(`${prefix}ua`, settings.userAgent);
  params.set(`${prefix}timeout`, String(settings.timeout));
}

export function buildProxyUrl(
  target: string,
  settings: ProxySettings,
  mode: ProxyMode = "document",
  nonce?: number,
) {
  const params = new URLSearchParams();
  params.set("url", target);
  params.set("mode", mode);
  appendSettings(params, settings);
  if (nonce !== undefined) params.set("r", String(nonce));
  return `/api/proxy?${params.toString()}`;
}

export function buildGetFormFields(target: string, settings: ProxySettings) {
  const params = new URLSearchParams();
  params.set("__url", target);
  params.set("__mode", "document");
  appendSettings(params, settings, true);
  return params;
}

export function isProxyOptionKey(key: string) {
  return (OPTION_KEYS as readonly string[]).includes(key);
}

export function formatBytes(bytes: number) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function displayHost(value: string) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return value;
  }
}
