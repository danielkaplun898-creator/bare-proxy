import { lookup } from "node:dns/promises";
import {
  buildGetFormFields,
  buildProxyUrl,
  normalizeTarget,
  type ProxyMode,
  type ProxySettings,
} from "./proxy-shared";

export const MAX_DOCUMENT_BYTES = 6 * 1024 * 1024;
export const MAX_STYLESHEET_BYTES = 2 * 1024 * 1024;
export const MAX_REQUEST_BYTES = 2 * 1024 * 1024;

export class ProxyError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "ProxyError";
    this.status = status;
  }
}

function isPrivateIpv4(address: string) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 0 && parts[2] === 2) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0)
  );
}

function isPrivateAddress(address: string) {
  const normalized = address.toLowerCase().split("%")[0];
  if (normalized.includes(".")) return isPrivateIpv4(normalized);
  return (
    normalized === "::" ||
    normalized === "::1" ||
    normalized.startsWith("::ffff:") ||
    /^f[cd]/.test(normalized) ||
    /^fe[89ab]/.test(normalized) ||
    normalized.startsWith("ff") ||
    normalized.startsWith("2001:db8:")
  );
}

export async function assertPublicUrl(value: string | URL) {
  let url: URL;
  try {
    url = typeof value === "string" ? new URL(normalizeTarget(value)) : value;
  } catch (error) {
    throw new ProxyError(error instanceof Error ? error.message : "Invalid destination.", 400);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ProxyError("Only HTTP and HTTPS destinations are allowed.", 400);
  }
  if (url.username || url.password) {
    throw new ProxyError("Credentials in destination URLs are not allowed.", 400);
  }
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  if (port !== "80" && port !== "443") {
    throw new ProxyError("Only standard HTTP and HTTPS ports are allowed.", 400);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new ProxyError("Local and private network destinations are blocked.", 403);
  }

  let addresses;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ProxyError("The destination host could not be resolved.", 502);
  }
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new ProxyError("Local and private network destinations are blocked.", 403);
  }
  return url;
}

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export async function fetchUpstream(
  initialUrl: string,
  settings: ProxySettings,
  incoming: Request,
  body?: ArrayBuffer,
) {
  const startedAt = Date.now();
  let current = await assertPublicUrl(initialUrl);
  let method = incoming.method;
  let payload = body;
  const incomingHeaders = new Headers(incoming.headers);

  for (let redirect = 0; redirect <= 5; redirect += 1) {
    const headers = new Headers();
    headers.set("user-agent", settings.userAgent === "mobile" ? MOBILE_UA : DESKTOP_UA);
    headers.set(
      "accept",
      incomingHeaders.get("accept") ||
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    );
    const language = incomingHeaders.get("accept-language");
    if (language) headers.set("accept-language", language);
    const range = incomingHeaders.get("range");
    if (range && method === "GET") headers.set("range", range);
    if (settings.referrer) headers.set("referer", `${current.origin}/`);
    const contentType = incomingHeaders.get("content-type");
    if (payload && contentType) headers.set("content-type", contentType);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeout * 1000);
    let response: Response;
    try {
      response = await fetch(current, {
        method,
        headers,
        body: payload,
        redirect: "manual",
        signal: controller.signal,
        cache: settings.cache ? "default" : "no-store",
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new ProxyError(`The destination did not respond within ${settings.timeout} seconds.`, 504);
      }
      throw new ProxyError("The destination could not be reached. It may be offline or refusing connections.", 502);
    } finally {
      clearTimeout(timer);
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) return { response, finalUrl: current.toString(), durationMs: Date.now() - startedAt };
      if (redirect === 5) throw new ProxyError("The destination exceeded five redirects.", 508);
      current = await assertPublicUrl(new URL(location, current));
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
        method = "GET";
        payload = undefined;
      }
      continue;
    }

    return { response, finalUrl: current.toString(), durationMs: Date.now() - startedAt };
  }

  throw new ProxyError("The destination exceeded five redirects.", 508);
}

function shouldSkipUrl(value: string) {
  return /^(data|blob|mailto|tel|sms|about):/i.test(value) || value.startsWith("#");
}

function resolveAndProxy(value: string, base: string, settings: ProxySettings, mode: ProxyMode) {
  const clean = value.trim();
  if (!clean || shouldSkipUrl(clean)) return value;
  if (/^javascript:/i.test(clean)) return settings.scripts ? value : "#";
  try {
    const absolute = new URL(clean, base).toString();
    return buildProxyUrl(absolute, settings, mode);
  } catch {
    return value;
  }
}

function escapeAttribute(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export function rewriteCss(css: string, base: string, settings: ProxySettings) {
  let output = css.replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi, (match, quote: string, value: string) => {
    if (!settings.images && !/\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(value)) return "none";
    const proxied = resolveAndProxy(value, base, settings, "asset");
    return proxied === value ? match : `url(${quote}${proxied}${quote})`;
  });
  output = output.replace(/@import\s+(["'])(.*?)\1\s*;?/gi, (_match, quote: string, value: string) => {
    return `@import ${quote}${resolveAndProxy(value, base, settings, "asset")}${quote};`;
  });
  return output;
}

function rewriteSrcset(value: string, base: string, settings: ProxySettings) {
  return value
    .split(",")
    .map((candidate) => {
      const parts = candidate.trim().split(/\s+/);
      if (!parts[0]) return candidate;
      parts[0] = resolveAndProxy(parts[0], base, settings, "asset");
      return parts.join(" ");
    })
    .join(", ");
}

function rewriteTag(tag: string, base: string, settings: ProxySettings) {
  const tagName = tag.match(/^<\s*([a-z0-9-]+)/i)?.[1].toLowerCase() || "";
  if (tagName === "base") return "";
  if (!settings.scripts && tagName === "script") return "";

  let output = tag.replace(/\s+(integrity|crossorigin)\s*=\s*(["']).*?\2/gi, "");
  if (!settings.scripts) {
    output = output
      .replace(/\s+on[a-z]+\s*=\s*(["']).*?\1/gi, "")
      .replace(/\s+on[a-z]+\s*=\s*[^\s>]+/gi, "");
  }
  if (!settings.images && /^(img|image|source)$/.test(tagName)) {
    output = output
      .replace(/\s+(src|srcset|data-src|data-srcset)\s*=\s*(["']).*?\2/gi, "")
      .replace(/\s+(src|srcset|data-src|data-srcset)\s*=\s*[^\s>]+/gi, "");
    return `${output.slice(0, -1)} data-bare-media-off="">`;
  }

  output = output.replace(
    /\s+(href|src|action|poster|data-src)\s*=\s*(["'])(.*?)\2/gi,
    (match, attribute: string, quote: string, value: string) => {
      const attr = attribute.toLowerCase();
      const documentAttribute =
        ((tagName === "a" || tagName === "area") && attr === "href") ||
        (tagName === "form" && attr === "action") ||
        ((tagName === "iframe" || tagName === "frame") && attr === "src");
      if (!settings.images && attr === "poster") return "";
      const proxied = resolveAndProxy(value, base, settings, documentAttribute ? "document" : "asset");
      return match.replace(`${quote}${value}${quote}`, `${quote}${escapeAttribute(proxied)}${quote}`);
    },
  );

  output = output.replace(
    /\s+(href|src|action|poster|data-src)\s*=\s*([^\s"'=<>`]+)/gi,
    (_match, attribute: string, value: string) => {
      const attr = attribute.toLowerCase();
      const documentAttribute =
        ((tagName === "a" || tagName === "area") && attr === "href") ||
        (tagName === "form" && attr === "action") ||
        ((tagName === "iframe" || tagName === "frame") && attr === "src");
      if (!settings.images && attr === "poster") return "";
      const proxied = resolveAndProxy(value, base, settings, documentAttribute ? "document" : "asset");
      return ` ${attribute}="${escapeAttribute(proxied)}"`;
    },
  );

  output = output.replace(/\s+(srcset|data-srcset)\s*=\s*(["'])(.*?)\2/gi, (_match, attribute: string, quote: string, value: string) => {
    return ` ${attribute}=${quote}${escapeAttribute(rewriteSrcset(value, base, settings))}${quote}`;
  });

  if (/\sstyle\s*=\s*(["'])/i.test(output)) {
    output = output.replace(/\sstyle\s*=\s*(["'])(.*?)\1/gi, (_match, quote: string, value: string) => {
      return ` style=${quote}${escapeAttribute(rewriteCss(value, base, settings))}${quote}`;
    });
  }

  const isGetForm = !/\smethod\s*=/i.test(output) || /method\s*=\s*(["']?)get\1/i.test(output);
  if (tagName === "form" && isGetForm) {
    const fields = buildGetFormFields(new URL(resolveAction(output, base), base).toString(), settings);
    const hidden = Array.from(fields.entries())
      .map(([key, value]) => `<input type="hidden" name="${key}" value="${escapeAttribute(value)}">`)
      .join("");
    if (/\saction\s*=/i.test(output)) {
      output = output.replace(/action\s*=\s*(["']).*?\1/i, 'action="/api/proxy"');
    } else {
      output = output.replace(/^<form/i, '<form action="/api/proxy"');
    }
    output = `${output.slice(0, -1)}>${hidden}`;
  }
  return output;
}

function resolveAction(formTag: string, base: string) {
  const match = formTag.match(/\saction\s*=\s*(["'])(.*?)\1/i);
  if (!match) return base;
  const value = match[2].replace(/&amp;/g, "&");
  if (value.startsWith("/api/proxy?")) {
    try {
      return new URL(value, "http://bare.local").searchParams.get("url") || base;
    } catch {
      return base;
    }
  }
  return value;
}

export function rewriteHtml(html: string, base: string, settings: ProxySettings) {
  let output = html;
  if (!settings.scripts) {
    output = output.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "").replace(/<script\b[^>]*\/>/gi, "");
  }
  output = output
    .replace(/<meta\b[^>]*http-equiv\s*=\s*(["'])content-security-policy\1[^>]*>/gi, "")
    .replace(/<meta\b[^>]*http-equiv\s*=\s*(["'])refresh\1[^>]*>/gi, (tag) => {
      return tag.replace(/content\s*=\s*(["'])(.*?)\1/i, (_match, quote: string, content: string) => {
        const parts = content.split(/;\s*url=/i);
        if (parts.length !== 2) return _match;
        return `content=${quote}${parts[0]};url=${escapeAttribute(resolveAndProxy(parts[2], base, settings, "document"))}${quote}`;
      });
    });

  output = output.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, (block) => {
    return block.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/i, (_match, open: string, css: string, close: string) => {
      return `${open}${rewriteCss(css, base, settings)}${close}`;
    });
  });

  const scriptBlocks: string[] = [];
  output = output.replace(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi, (block, attributes: string) => {
    const opening = rewriteTag(`<script${attributes}>`, base, settings);
    const body = block.match(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/i)?.[1] || "";
    const marker = `<!--BARE-SCRIPT-${scriptBlocks.length}-->`;
    scriptBlocks.push(`${opening}${body}</script>`);
    return marker;
  });
  output = output.replace(/<\/?[a-z][^>]*>/gi, (tag) => {
    if (tag.startsWith("</")) return tag;
    return rewriteTag(tag, base, settings);
  });
  output = output.replace(/<!--BARE-SCRIPT-(\d+)-->/g, (_marker, index: string) => scriptBlocks[Number(index)] || "");

  const utility = `<meta name="referrer" content="${settings.referrer ? "origin" : "no-referrer"}"><style>html{color-scheme:light;filter:grayscale(1)!important}[data-bare-media-off]{display:none!important}</style>`;
  if (/<head\b[^>]*>/i.test(output)) return output.replace(/<head\b[^>]*>/i, (head) => `${head}${utility}`);
  return `${utility}${output}`;
}

export async function readLimitedText(response: Response, maximum: number) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maximum) {
    await response.body?.cancel();
    throw new ProxyError("This document is larger than the proxy's 6 MB text limit.", 413);
  }
  if (!response.body) return { text: "", bytes: 0 };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maximum) {
        await reader.cancel();
        throw new ProxyError("This document is larger than the proxy's text limit.", 413);
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder().decode(merged), bytes: total };
}

export function extractTitle(html: string, fallback: string) {
  const raw = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim();
  if (!raw) return fallback;
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .slice(0, 180);
}

export function proxyErrorPage(message: string, status: number) {
  const safe = message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Request failed</title><style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#000;font:14px/1.5 Arial,sans-serif;display:grid;place-items:center;min-height:100vh;padding:32px}main{max-width:520px;width:100%;border:1px solid #000;padding:32px}b{font:11px/1 monospace;letter-spacing:.14em}h1{font-size:36px;line-height:1;margin:48px 0 20px}p{margin:0 0 32px}a{color:#000;font-weight:700}</style></head><body><main><b>BARE / UPSTREAM ${status}</b><h1>Request failed.</h1><p>${safe}</p><a href="">Retry request</a></main></body></html>`;
}
