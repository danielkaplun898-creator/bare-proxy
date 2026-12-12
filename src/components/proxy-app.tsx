"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Icon } from "./icons";
import {
  buildProxyUrl,
  DEFAULT_SETTINGS,
  displayHost,
  formatBytes,
  normalizeTarget,
  type HistoryEntry,
  type ProxySettings,
} from "@/lib/proxy-shared";

const QUICK_STARTS = [
  {
    url: "https://example.com",
    name: "Example",
    label: "A tiny standards page. Ideal for a connectivity check.",
    index: "01",
  },
  {
    url: "https://www.wikipedia.org",
    name: "Wikipedia",
    label: "A text-first encyclopedia with styles and images.",
    index: "02",
  },
  {
    url: "https://developer.mozilla.org/en-US/",
    name: "MDN Web Docs",
    label: "Technical documentation and a more complex stylesheet.",
    index: "03",
  },
];

const FAQS = [
  {
    question: "Is this a VPN?",
    answer:
      "No. Bare relays pages opened inside this browser view; it does not route your device, other tabs, or other applications. It is a lightweight reading proxy, not a network-wide privacy tool.",
  },
  {
    question: "Why are scripts off initially?",
    answer:
      "Leaving scripts off makes many reading-focused pages faster and quieter. Turn them on per session when a destination needs them. Inline script API calls, authentication flows, service workers, and anti-bot systems can still be incompatible with a small proxy.",
  },
  {
    question: "What does Bare store?",
    answer:
      "Document requests are stored against a random, anonymous session cookie so your log survives reloads. The log includes addresses, titles, status, size, and timing. Assets are not logged. Settings stay in local storage on this device. Upstream cookies are not retained in a server-side cookie jar.",
  },
  {
    question: "Why can I not open a local address?",
    answer:
      "The server accepts public HTTP and HTTPS hosts on standard ports only. Localhost, private address ranges, link-local addresses, and non-web protocols are rejected before fetching. Redirect destinations are checked again on every hop.",
  },
];

type Panel = "history" | "settings" | null;
type Toast = { id: number; message: string } | null;

export default function ProxyApp() {
  const [input, setInput] = useState("");
  const [currentUrl, setCurrentUrl] = useState("");
  const [frameTarget, setFrameTarget] = useState("");
  const [settings, setSettings] = useState<ProxySettings>(DEFAULT_SETTINGS);
  const [settingsReady, setSettingsReady] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(false);
  const [navigation, setNavigation] = useState<{ entries: string[]; index: number }>({ entries: [], index: -1 });
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [metrics, setMetrics] = useState<HistoryEntry | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [historyFilter, setHistoryFilter] = useState<"all" | "saved">("all");
  const [historyQuery, setHistoryQuery] = useState("");
  const [busyFavorite, setBusyFavorite] = useState("");
  const [clearArmed, setClearArmed] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const toastId = useRef(0);
  const committedResponseId = useRef("");

  const notify = useCallback((message: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, message });
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const response = await fetch("/api/history", { cache: "no-store" });
      const data = (await response.json()) as { entries?: HistoryEntry[]; error?: string };
      if (!response.ok) throw new Error(data.error || "History is unavailable.");
      const entries = Array.isArray(data.entries) ? data.entries : [];
      setHistory(entries);
      setHistoryError("");
      return entries;
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "History is unavailable.");
      return [] as HistoryEntry[];
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshHistory();
    try {
      const stored = window.localStorage.getItem("bare-settings");
      if (stored) {
        const value = JSON.parse(stored) as Partial<ProxySettings>;
        setSettings({
          scripts: typeof value.scripts === "boolean" ? value.scripts : DEFAULT_SETTINGS.scripts,
          images: typeof value.images === "boolean" ? value.images : DEFAULT_SETTINGS.images,
          cache: typeof value.cache === "boolean" ? value.cache : DEFAULT_SETTINGS.cache,
          referrer: typeof value.referrer === "boolean" ? value.referrer : DEFAULT_SETTINGS.referrer,
          userAgent: value.userAgent === "mobile" ? "mobile" : "desktop",
          timeout: [8, 15, 30].includes(Number(value.timeout)) ? Number(value.timeout) : DEFAULT_SETTINGS.timeout,
        });
      }
    } catch {
      // Invalid or unavailable local storage simply falls back to defaults.
    } finally {
      setSettingsReady(true);
    }
  }, [refreshHistory]);

  useEffect(() => {
    if (!settingsReady) return;
    try {
      window.localStorage.setItem("bare-settings", JSON.stringify(settings));
    } catch {
      // Browsing still works when storage is disabled.
    }
  }, [settings, settingsReady]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!clearArmed) return;
    const timer = window.setTimeout(() => setClearArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [clearArmed]);

  useEffect(() => {
    if (!panel) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 120);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKey);
    };
  }, [panel]);

  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hero = document.querySelector<HTMLElement>(".hero");
    const scene = document.querySelector<HTMLElement>(".request-scene");
    let frame = 0;

    const update = () => {
      frame = 0;
      if (hero) {
        const rect = hero.getBoundingClientRect();
        const progress = Math.max(0, Math.min(1, -rect.top / Math.max(rect.height * 0.9, 1)));
        hero.style.setProperty("--hero-y", `${progress * -13}vh`);
        hero.style.setProperty("--hero-scale", String(1 - progress * 0.11));
        hero.style.setProperty("--hero-opacity", String(1 - progress * 0.78));
        hero.style.setProperty("--aperture-scale", String(1 + progress * 1.7));
        hero.style.setProperty("--aperture-x", `${progress * 18}vw`);
      }
      if (scene) {
        const rect = scene.getBoundingClientRect();
        const progress = reduceMotion
          ? 1
          : Math.max(0, Math.min(1, (window.innerHeight * 0.9 - rect.top) / Math.max(rect.height * 0.75, 1)));
        scene.style.setProperty("--spread", `${(1 - progress) * 120}px`);
        scene.style.setProperty("--spread-negative", `${(1 - progress) * -120}px`);
        scene.style.setProperty("--scene-tilt", `${(1 - progress) * 7}deg`);
        scene.style.setProperty("--scene-tilt-negative", `${(1 - progress) * -7}deg`);
        scene.style.setProperty("--gather-scale", String(0.78 + progress * 0.22));
        scene.style.setProperty("--line-scale", String(progress));
      }
    };
    const requestUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);

    const reveals = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (reduceMotion) {
      reveals.forEach((element) => element.classList.add("is-visible"));
    }
    const observer = reduceMotion
      ? null
      : new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (entry.isIntersecting) {
                entry.target.classList.add("is-visible");
                observer?.unobserve(entry.target);
              }
            });
          },
          { threshold: 0.12, rootMargin: "0px 0px -8%" },
        );
    if (!reduceMotion) reveals.forEach((element) => observer?.observe(element));
    return () => {
      window.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
      if (frame) window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, []);

  const beginLoad = (raw: string, addToNavigation = true) => {
    let target: string;
    try {
      target = normalizeTarget(raw);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Enter a valid destination.");
      return false;
    }
    setCurrentUrl(target);
    setFrameTarget(target);
    setInput(target);
    setMetrics(null);
    setLoading(true);
    setNonce((value) => value + 1);
    if (addToNavigation) {
      setNavigation((previous) => {
        if (previous.entries[previous.index] === target) return previous;
        const entries = [...previous.entries.slice(0, previous.index + 1), target].slice(-40);
        return { entries, index: entries.length - 1 };
      });
    }
    return true;
  };

  const goFromHero = (event?: FormEvent) => {
    event?.preventDefault();
    if (beginLoad(input)) {
      window.setTimeout(() => document.getElementById("browser")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    }
  };

  const goFromToolbar = (event: FormEvent) => {
    event.preventDefault();
    beginLoad(input);
  };

  const goBack = () => {
    if (navigation.index <= 0) return;
    const index = navigation.index - 1;
    const target = navigation.entries[index];
    setNavigation({ entries: navigation.entries, index });
    beginLoad(target, false);
  };

  const goForward = () => {
    if (navigation.index < 0 || navigation.index >= navigation.entries.length - 1) return;
    const index = navigation.index + 1;
    const target = navigation.entries[index];
    setNavigation({ entries: navigation.entries, index });
    beginLoad(target, false);
  };

  const reload = () => {
    if (!currentUrl) return;
    setFrameTarget(currentUrl);
    setLoading(true);
    setMetrics(null);
    setNonce((value) => value + 1);
  };

  const updateSettings = (patch: Partial<ProxySettings>) => {
    setSettings((previous) => ({ ...previous, ...patch }));
    if (currentUrl) {
      setFrameTarget(currentUrl);
      setLoading(true);
      setMetrics(null);
      setNonce((value) => value + 1);
    }
  };

  const handleFrameLoad = async () => {
    const entries = await refreshHistory();
    const latest = entries[0];
    if (latest && latest.id !== committedResponseId.current) {
      committedResponseId.current = latest.id;
      setMetrics(latest);
      if (latest.finalUrl !== currentUrl) {
        setCurrentUrl(latest.finalUrl);
        setInput(latest.finalUrl);
        setNavigation((previous) => {
          if (previous.entries[previous.index] === latest.finalUrl) return previous;
          const next = [...previous.entries.slice(0, previous.index + 1), latest.finalUrl].slice(-40);
          return { entries: next, index: next.length - 1 };
        });
      }
      if (latest.status >= 400) notify(`Upstream returned ${latest.status}. ${latest.title}.`);
    }
    setLoading(false);
  };

  const toggleFavorite = async (entry: HistoryEntry) => {
    setBusyFavorite(entry.id);
    try {
      const response = await fetch("/api/history", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: entry.id, favorite: !entry.favorite }),
      });
      const data = (await response.json()) as { entry?: HistoryEntry; error?: string };
      if (!response.ok || !data.entry) throw new Error(data.error || "Could not save this entry.");
      setHistory((items) => items.map((item) => (item.id === entry.id ? data.entry! : item)));
      notify(data.entry.favorite ? "Saved to favorites." : "Removed from favorites.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save this entry.");
    } finally {
      setBusyFavorite("");
    }
  };

  const removeEntry = async (id: string) => {
    try {
      const response = await fetch(`/api/history?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Could not remove this entry.");
      setHistory((items) => items.filter((item) => item.id !== id));
      if (metrics?.id === id) setMetrics(null);
      notify("History entry removed.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not remove this entry.");
    }
  };

  const clearHistory = async () => {
    if (!clearArmed) {
      setClearArmed(true);
      return;
    }
    try {
      const response = await fetch("/api/history", { method: "DELETE" });
      if (!response.ok) throw new Error("Could not clear history.");
      setHistory([]);
      setMetrics(null);
      setClearArmed(false);
      notify("Session history cleared.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not clear history.");
    }
  };

  const exportHistory = () => {
    if (!history.length) return;
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), entries: history }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = `bare-history-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(href);
    notify(`Exported ${history.length} history ${history.length === 1 ? "entry" : "entries"}.`);
  };

  const copyDestination = async () => {
    if (!currentUrl) return;
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(currentUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      const text = document.createElement("textarea");
      text.value = currentUrl;
      text.style.position = "fixed";
      text.style.opacity = "0";
      document.body.appendChild(text);
      text.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      } finally {
        text.remove();
      }
    }
    notify(copied ? "Destination copied." : "Copy was blocked. Select the address manually.");
  };

  const frameUrl = useMemo(
    () => (frameTarget ? buildProxyUrl(frameTarget, settings, "document", nonce) : ""),
    [frameTarget, settings, nonce],
  );

  const visibleHistory = useMemo(() => {
    const query = historyQuery.trim().toLowerCase();
    return history.filter((entry) => {
      if (historyFilter === "saved" && !entry.favorite) return false;
      if (!query) return true;
      return `${entry.title} ${entry.finalUrl}`.toLowerCase().includes(query);
    });
  }, [history, historyFilter, historyQuery]);

  const canGoBack = navigation.index > 0;
  const canGoForward = navigation.index >= 0 && navigation.index < navigation.entries.length - 1;
  const sandbox = `allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads${settings.scripts ? " allow-scripts" : ""}`;

  return (
    <main>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-grid" aria-hidden="true" />
        <div className="hero-aperture" aria-hidden="true">
          <div className="aperture-ring aperture-ring-one" />
          <div className="aperture-ring aperture-ring-two" />
          <span className="aperture-cross aperture-cross-x" />
          <span className="aperture-cross aperture-cross-y" />
        </div>
        <header className="site-header hero-enter" style={{ "--delay": "80ms" } as React.CSSProperties}>
          <a href="#top" className="wordmark" aria-label="Bare home">
            <span className="brand-mark" aria-hidden="true"><i /><i /></span>
            BARE<span className="wordmark-sub">/ PROXY</span>
          </a>
          <div className="header-center"><span className="status-dot" /> PUBLIC WEB RELAY</div>
          <button className="header-action" onClick={() => setPanel("history")}>
            ACTIVITY <span>{String(history.length).padStart(2, "0")}</span>
          </button>
        </header>

        <div className="hero-content" id="top">
          <div className="hero-kicker hero-enter" style={{ "--delay": "160ms" } as React.CSSProperties}>
            <span>01 / LIGHTWEIGHT BY DESIGN</span>
            <span>HTTP + HTTPS</span>
          </div>
          <h1 id="hero-title" className="hero-title">
            <span className="title-mask"><span className="title-line">LESS</span></span>
            <span className="title-mask title-mask-indent"><span className="title-line title-line-delay">BETWEEN.</span></span>
          </h1>
          <div className="hero-bottom">
            <p className="hero-description hero-enter" style={{ "--delay": "620ms" } as React.CSSProperties}>
              A small, sharp passage to the public web. Strip scripts, keep the reading, and see exactly what came back.
            </p>
            <form className="hero-form hero-enter" style={{ "--delay": "720ms" } as React.CSSProperties} onSubmit={goFromHero}>
              <label htmlFor="hero-address">DESTINATION</label>
              <div className="hero-input-row">
                <input
                  id="hero-address"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder="https://example.com"
                  inputMode="url"
                  autoComplete="url"
                  spellCheck={false}
                  aria-label="Web address to proxy"
                />
                <button type="submit" aria-label="Open destination through Bare">
                  <span>GO</span><Icon name="arrow" />
                </button>
              </div>
              <div className="hero-form-meta"><span>PUBLIC HOSTS ONLY</span><span>NO ACCOUNT</span><span>NO COLOR</span></div>
            </form>
          </div>
        </div>
        <div className="hero-scroll" aria-hidden="true"><span /> SCROLL TO BROWSER</div>
      </section>

      <section className="browser-section" id="browser" aria-label="Web proxy browser">
        <div className="section-rule" data-reveal>
          <span>02 / BROWSER</span>
          <span>YOUR REQUEST, VISIBLE END TO END</span>
        </div>
        <div className="browser-shell" data-reveal>
          <div className="browser-topbar">
            <div className="browser-mini-brand"><span className="brand-mark" aria-hidden="true"><i /><i /></span> BARE</div>
            <div className="browser-controls">
              <button className="icon-button" onClick={goBack} disabled={!canGoBack} aria-label="Back"><Icon name="back" /></button>
              <button className="icon-button" onClick={goForward} disabled={!canGoForward} aria-label="Forward"><Icon name="forward" /></button>
              <button className={`icon-button ${loading ? "is-spinning" : ""}`} onClick={reload} disabled={!currentUrl || loading} aria-label="Reload"><Icon name="reload" /></button>
            </div>
            <form className="address-bar" onSubmit={goFromToolbar}>
              <span className="address-protocol" aria-hidden="true">{currentUrl ? "//" : "→"}</span>
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Enter a public web address"
                aria-label="Proxy address"
                inputMode="url"
                autoComplete="url"
                spellCheck={false}
              />
              <button type="submit">OPEN <Icon name="arrow" /></button>
            </form>
            <div className="browser-tools">
              <button className="tool-button" onClick={() => setPanel("history")}><Icon name="history" /><span>LOG</span></button>
              <button className={`tool-button ${panel === "settings" ? "is-active" : ""}`} onClick={() => setPanel("settings")}><Icon name="settings" /><span>TUNE</span></button>
            </div>
          </div>

          <div className="browser-statusbar">
            <div className="destination-name">
              <span className={`status-dot ${loading ? "is-pulsing" : ""}`} />
              <span>{currentUrl ? displayHost(currentUrl) : "READY FOR A DESTINATION"}</span>
            </div>
            <div className="response-metrics" aria-live="polite">
              <Metric label="STATUS" value={loading ? "FETCHING" : metrics ? String(metrics.status) : "—"} />
              <Metric label="TIME" value={metrics ? `${metrics.durationMs} MS` : "—"} />
              <Metric label="SIZE" value={metrics ? formatBytes(metrics.bytes) : "—"} />
              <Metric label="SCRIPTS" value={settings.scripts ? "ON" : "OFF"} />
            </div>
          </div>

          <div className="viewport">
            {loading && <div className="loading-line" aria-label="Loading destination"><span /></div>}
            {!currentUrl ? (
              <div className="viewport-empty">
                <div className="empty-intro">
                  <span className="eyebrow">READY WHEN YOU ARE</span>
                  <h2>Make the web<br />a little quieter.</h2>
                  <p>Start with a lightweight page or enter any public HTTP(S) address above. Nothing is requested until you choose a destination.</p>
                </div>
                <div className="quick-list">
                  {QUICK_STARTS.map((item) => (
                    <button key={item.url} onClick={() => beginLoad(item.url)}>
                      <span className="quick-index">{item.index}</span>
                      <span><strong>{item.name}</strong><small>{item.label}</small></span>
                      <Icon name="arrow" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <iframe
                key={frameUrl}
                src={frameUrl}
                className="proxy-frame"
                title={`Proxied page: ${currentUrl}`}
                sandbox={sandbox}
                referrerPolicy={settings.referrer ? "origin" : "no-referrer"}
                onLoad={() => void handleFrameLoad()}
              />
            )}
          </div>

          <div className="browser-footer">
            <div className="page-title-block">
              <span>LAST RESPONSE</span>
              <strong>{metrics?.title || (loading ? "Opening a direct server-to-server request…" : "No response yet")}</strong>
            </div>
            <div className="page-actions">
              <button onClick={() => void copyDestination()} disabled={!currentUrl}><Icon name="copy" /> COPY DESTINATION</button>
              <a href={currentUrl || undefined} target="_blank" rel="noreferrer" aria-disabled={!currentUrl} className={!currentUrl ? "is-disabled" : ""}><Icon name="external" /> OPEN DIRECT</a>
            </div>
          </div>
        </div>
        <p className="browser-note" data-reveal>
          <span>NOTE /</span> Bare is built for public reading, not account sessions. Complex applications may need a direct connection.
        </p>
      </section>

      <section className="request-section" aria-labelledby="request-title">
        <div className="section-rule section-rule-dark" data-reveal>
          <span>03 / THE ROUTE</span><span>THREE DELIBERATE MOVES</span>
        </div>
        <div className="request-heading" data-reveal>
          <h2 id="request-title">A straight line<br />through the noise.</h2>
          <p>No browser extension. No client-side tunnel. Just a validated server request, a small rewriting layer, and a readable response.</p>
        </div>
        <div className="request-scene">
          <div className="scene-track" aria-hidden="true"><span /></div>
          <article className="scene-node scene-node-left">
            <span className="scene-number">01</span><span className="scene-tag">DESTINATION</span>
            <h3>Check the address.</h3>
            <p>Only public HTTP(S) hosts on standard ports. Private networks and embedded credentials are refused.</p>
            <code>normalize → resolve → validate</code>
          </article>
          <article className="scene-node scene-node-center">
            <span className="scene-number">02</span><span className="scene-tag">UPSTREAM</span>
            <h3>Fetch with limits.</h3>
            <p>Your script, media, user-agent, cache, referrer, and timeout choices shape the outgoing request.</p>
            <code>5 redirects / 8–30 seconds</code>
          </article>
          <article className="scene-node scene-node-right">
            <span className="scene-number">03</span><span className="scene-tag">RESPONSE</span>
            <h3>Rewrite the path.</h3>
            <p>Links, forms, srcsets, stylesheets, and CSS URLs return through Bare. Binary assets stream without buffering.</p>
            <code>status + timing + bytes</code>
          </article>
        </div>
        <div className="limits-grid" data-reveal>
          <Limit value="6 MB" label="HTML TEXT CEILING" />
          <Limit value="2 MB" label="FORM PAYLOAD CEILING" />
          <Limit value="05" label="REDIRECT HOP LIMIT" />
          <Limit value="00" label="UPSTREAM COOKIES STORED" />
        </div>
      </section>

      <section className="details-section" aria-labelledby="details-title">
        <div className="section-rule" data-reveal><span>04 / GOOD TO KNOW</span><span>SMALL TOOL, CLEAR EDGES</span></div>
        <div className="details-layout">
          <div className="details-intro" data-reveal>
            <span className="eyebrow">HONEST BY DEFAULT</span>
            <h2 id="details-title">Useful because<br />it has limits.</h2>
            <p>Bare favors a small request path over pretending every site is compatible. The direct-open action is always one click away when a page needs its original environment.</p>
            <button className="text-link" onClick={() => setPanel("settings")}>REVIEW REQUEST SETTINGS <Icon name="arrow" /></button>
          </div>
          <div className="faq-list" data-reveal>
            {FAQS.map((item, index) => <FaqItem key={item.question} {...item} index={index + 1} />)}
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <a href="#top" className="wordmark"><span className="brand-mark" aria-hidden="true"><i /><i /></span> BARE<span className="wordmark-sub">/ PROXY</span></a>
        <p>PUBLIC WEB, LESS BETWEEN.</p>
        <a href="#browser">OPEN BROWSER <span>↑</span></a>
      </footer>

      <div className={`drawer-layer ${panel ? "is-open" : ""}`} aria-hidden={!panel}>
        <button className="drawer-backdrop" onClick={() => setPanel(null)} aria-label="Close panel" tabIndex={panel ? 0 : -1} />
        <aside className="drawer" role="dialog" aria-modal="true" aria-label={panel === "settings" ? "Request settings" : "Request history"}>
          <div className="drawer-header">
            <div><span className="eyebrow">BARE / CONTROL</span><h2>{panel === "settings" ? "Request settings" : "Activity log"}</h2></div>
            <button ref={closeButtonRef} className="icon-button drawer-close" onClick={() => setPanel(null)} aria-label="Close panel" tabIndex={panel ? 0 : -1}><Icon name="close" /></button>
          </div>

          <div className={`drawer-view ${panel === "history" ? "is-current" : ""}`}>
            {panel === "history" && (
              <>
                <div className="history-toolbar">
                  <div className="segmented">
                    <button className={historyFilter === "all" ? "is-selected" : ""} onClick={() => setHistoryFilter("all")}>ALL {history.length}</button>
                    <button className={historyFilter === "saved" ? "is-selected" : ""} onClick={() => setHistoryFilter("saved")}>SAVED {history.filter((entry) => entry.favorite).length}</button>
                  </div>
                  <input value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} placeholder="Filter by title or address" aria-label="Filter history" />
                </div>
                <div className="history-list">
                  {historyLoading ? (
                    <div className="history-skeleton"><span /><span /><span /></div>
                  ) : visibleHistory.length ? (
                    visibleHistory.map((entry) => (
                      <article className="history-entry" key={entry.id}>
                        <button className="history-open" onClick={() => { setPanel(null); beginLoad(entry.finalUrl); window.setTimeout(() => document.getElementById("browser")?.scrollIntoView({ behavior: "smooth" }), 80); }}>
                          <span className="history-entry-top"><b>{entry.status}</b><time>{formatTime(entry.createdAt)}</time></span>
                          <strong>{entry.title}</strong>
                          <small>{entry.finalUrl}</small>
                          <span className="history-meta">{formatBytes(entry.bytes)} / {entry.durationMs} MS / {entry.contentType.split(";")[0]}</span>
                        </button>
                        <div className="history-entry-actions">
                          <button onClick={() => void toggleFavorite(entry)} disabled={busyFavorite === entry.id} className={entry.favorite ? "is-favorite" : ""} aria-label={entry.favorite ? "Remove from favorites" : "Add to favorites"}><Icon name="star" /></button>
                          <button onClick={() => void removeEntry(entry.id)} aria-label="Delete history entry"><Icon name="trash" /></button>
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className="history-empty">
                      <span className="empty-cross" aria-hidden="true">+</span>
                      <h3>{history.length ? "No matching entries." : "Your route is clear."}</h3>
                      <p>{history.length ? "Try a different filter or search term." : "Document requests will appear here with their actual response status, timing, and size."}</p>
                      {historyQuery || historyFilter === "saved" ? <button onClick={() => { setHistoryQuery(""); setHistoryFilter("all"); }}>RESET FILTERS</button> : null}
                    </div>
                  )}
                  {historyError && <p className="inline-error">{historyError} Browsing remains available.</p>}
                </div>
                <div className="drawer-footer history-footer">
                  <button onClick={exportHistory} disabled={!history.length}><Icon name="download" /> EXPORT JSON</button>
                  <button onClick={() => void clearHistory()} disabled={!history.length} className={clearArmed ? "danger-confirm" : ""}><Icon name="trash" /> {clearArmed ? "CONFIRM CLEAR" : "CLEAR LOG"}</button>
                </div>
              </>
            )}
          </div>

          <div className={`drawer-view ${panel === "settings" ? "is-current" : ""}`}>
            {panel === "settings" && (
              <>
                <p className="settings-intro">Changes save on this device and reload the open page. Defaults favor lightweight, script-free reading.</p>
                <div className="settings-group">
                  <SettingToggle title="Allow scripts" description="Rewrite and execute external scripts inside an opaque sandbox." checked={settings.scripts} onChange={(checked) => updateSettings({ scripts: checked })} />
                  <SettingToggle title="Load visual media" description="Load images and CSS backgrounds. Turn off for text-first reading." checked={settings.images} onChange={(checked) => updateSettings({ images: checked })} />
                  <SettingToggle title="Cache assets" description="Allow five-minute asset caching. Documents are never cached." checked={settings.cache} onChange={(checked) => updateSettings({ cache: checked })} />
                  <SettingToggle title="Send origin referrer" description="Send only the destination origin, never your local Bare address." checked={settings.referrer} onChange={(checked) => updateSettings({ referrer: checked })} />
                </div>
                <fieldset className="settings-fieldset">
                  <legend>USER AGENT</legend>
                  <p>Choose the request profile sent upstream.</p>
                  <div className="segmented segmented-large">
                    <button className={settings.userAgent === "desktop" ? "is-selected" : ""} onClick={() => updateSettings({ userAgent: "desktop" })}>DESKTOP</button>
                    <button className={settings.userAgent === "mobile" ? "is-selected" : ""} onClick={() => updateSettings({ userAgent: "mobile" })}>MOBILE</button>
                  </div>
                </fieldset>
                <fieldset className="settings-fieldset">
                  <legend>UPSTREAM TIMEOUT</legend>
                  <p>Stop waiting after this many seconds.</p>
                  <div className="segmented segmented-large segmented-three">
                    {[8, 15, 30].map((timeout) => <button key={timeout} className={settings.timeout === timeout ? "is-selected" : ""} onClick={() => updateSettings({ timeout })}>{timeout} SEC</button>)}
                  </div>
                </fieldset>
                <div className="settings-policy">
                  <span>ALWAYS ON</span>
                  <ul><li>Private network blocking</li><li>Redirect validation on every hop</li><li>No upstream cookie jar</li><li>Opaque frame origin</li><li>Monochrome document rendering</li></ul>
                </div>
                <div className="drawer-footer settings-footer">
                  <button onClick={() => updateSettings({ ...DEFAULT_SETTINGS })}><Icon name="reload" /> RESET DEFAULTS</button>
                  <span>SAVED LOCALLY</span>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {toast && <div className="toast" key={toast.id}><span className="status-dot" /><span>{toast.message}</span><button onClick={() => setToast(null)} aria-label="Dismiss notification"><Icon name="close" /></button></div>}
      </div>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <span className="metric"><small>{label}</small><b>{value}</b></span>;
}

function Limit({ value, label }: { value: string; label: string }) {
  return <div className="limit"><strong>{value}</strong><span>{label}</span></div>;
}

function SettingToggle({ title, description, checked, onChange }: { title: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="setting-toggle">
      <div><h3>{title}</h3><p>{description}</p></div>
      <button className={`switch ${checked ? "is-on" : ""}`} role="switch" aria-checked={checked} aria-label={title} onClick={() => onChange(!checked)}><span /></button>
    </div>
  );
}

function FaqItem({ question, answer, index }: { question: string; answer: string; index: number }) {
  const [open, setOpen] = useState(index === 1);
  return (
    <article className={`faq-item ${open ? "is-open" : ""}`}>
      <button onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span>{String(index).padStart(2, "0")}</span><strong>{question}</strong><i><Icon name="plus" /></i>
      </button>
      <div className="faq-answer"><div><p>{answer}</p></div></div>
    </article>
  );
}

function formatTime(value: string) {
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return new Intl.DateTimeFormat(undefined, sameDay ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}
