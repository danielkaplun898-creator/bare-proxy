import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { saveHistory } from "@/lib/history-store";
import {
  assertPublicUrl,
  extractTitle,
  fetchUpstream,
  MAX_DOCUMENT_BYTES,
  MAX_REQUEST_BYTES,
  MAX_STYLESHEET_BYTES,
  ProxyError,
  proxyErrorPage,
  readLimitedText,
  rewriteCss,
  rewriteHtml,
} from "@/lib/proxy-server";
import {
  isProxyOptionKey,
  normalizeTarget,
  settingsFromParams,
  type ProxyMode,
} from "@/lib/proxy-shared";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SESSION_COOKIE = "bare_session";

function setSession(response: NextResponse, id: string, isNew: boolean) {
  if (isNew) {
    response.cookies.set(SESSION_COOKIE, id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}

function requestedTarget(params: URLSearchParams) {
  const isForm = params.has("__url");
  const raw = params.get("__url") || params.get("url");
  if (!raw) throw new ProxyError("A destination URL is required.", 400);
  const target = new URL(normalizeTarget(raw));
  if (isForm) {
    for (const [key, value] of params.entries()) {
      if (!isProxyOptionKey(key)) target.searchParams.append(key, value);
    }
  }
  return target.toString();
}

async function handle(request: Request) {
  const startedAt = Date.now();
  const requestUrl = new URL(request.url);
  const params = requestUrl.searchParams;
  const settings = settingsFromParams(params);
  const mode: ProxyMode = params.get("mode") === "asset" || params.get("__mode") === "asset" ? "asset" : "document";
  const cookieStore = await cookies();
  const existingSession = cookieStore.get(SESSION_COOKIE)?.value;
  const sessionId = existingSession || randomUUID();
  let target = "";

  try {
    target = requestedTarget(params);
    await assertPublicUrl(target);
    if (mode === "asset" && request.method !== "GET" && request.method !== "HEAD") {
      throw new ProxyError("Assets can only be fetched with GET or HEAD.", 405);
    }

    let payload: ArrayBuffer | undefined;
    if (request.method === "POST") {
      const declared = Number(request.headers.get("content-length") || 0);
      if (declared > MAX_REQUEST_BYTES) throw new ProxyError("Form submissions are limited to 2 MB.", 413);
      payload = await request.arrayBuffer();
      if (payload.byteLength > MAX_REQUEST_BYTES) throw new ProxyError("Form submissions are limited to 2 MB.", 413);
    }

    const { response, finalUrl, durationMs } = await fetchUpstream(target, settings, request, payload);
    const contentType = response.headers.get("content-type") || "application/octet-stream";
    const isHtml = /text\/html|application\/xhtml\+xml/i.test(contentType);
    const isCss = /text\/css/i.test(contentType);
    let body: BodyInit | null = request.method === "HEAD" ? null : response.body;
    let bytes = Number(response.headers.get("content-length") || 0);
    let title = displayTitle(finalUrl);

    if (isHtml || isCss) {
      const result = await readLimitedText(response, isHtml ? MAX_DOCUMENT_BYTES : MAX_STYLESHEET_BYTES);
      const transformed = isHtml
        ? rewriteHtml(result.text, finalUrl, settings)
        : rewriteCss(result.text, finalUrl, settings);
      body = request.method === "HEAD" ? null : transformed;
      bytes = result.bytes;
      if (isHtml) title = extractTitle(result.text, displayTitle(finalUrl));
    }

    const headers = new Headers();
    headers.set("content-type", contentType);
    headers.set("cache-control", mode === "asset" && settings.cache ? "public, max-age=300" : "no-store");
    headers.set("referrer-policy", settings.referrer ? "origin" : "no-referrer");
    headers.set("x-content-type-options", "nosniff");
    headers.set("x-proxy-final-url", finalUrl);
    headers.set("x-proxy-upstream-status", String(response.status));
    headers.set("x-proxy-duration-ms", String(durationMs));
    const language = response.headers.get("content-language");
    if (language) headers.set("content-language", language);
    const disposition = response.headers.get("content-disposition");
    if (disposition) headers.set("content-disposition", disposition);
    const acceptRanges = response.headers.get("accept-ranges");
    if (acceptRanges) headers.set("accept-ranges", acceptRanges);
    if (!isHtml && !isCss && response.headers.get("content-length")) {
      headers.set("content-length", response.headers.get("content-length")!);
    }
    if (response.status === 204 || response.status === 304) body = null;

    const output = new NextResponse(body, { status: response.status, headers });
    if (mode === "document" && request.method !== "HEAD") {
      await saveHistory({
        sessionId,
        url: target,
        finalUrl,
        title,
        status: response.status,
        durationMs: Date.now() - startedAt,
        bytes,
        contentType,
      });
    }
    return setSession(output, sessionId, !existingSession);
  } catch (error) {
    const proxyError = error instanceof ProxyError ? error : new ProxyError("The proxy could not complete this request.", 502);
    if (mode === "document" && target && request.method !== "HEAD") {
      await saveHistory({
        sessionId,
        url: target,
        finalUrl: target,
        title: "Request failed",
        status: proxyError.status,
        durationMs: Date.now() - startedAt,
        bytes: 0,
        contentType: "text/html",
      });
    }
    const output = new NextResponse(proxyErrorPage(proxyError.message, proxyError.status), {
      status: proxyError.status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
    return setSession(output, sessionId, !existingSession);
  }
}

function displayTitle(value: string) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return value;
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}

export async function HEAD(request: Request) {
  return handle(request);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: { allow: "GET, POST, HEAD, OPTIONS" } });
}
