# Bare — a lightweight monochrome web proxy

A Next.js 16 web proxy that fetches pages server-side, rewrites links, CSS and
images through `/api/proxy`, and renders a stripped-down, grayscale reading view.
It blocks private/local destinations (SSRF guard), caps response sizes, and
supports optional password protection.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

For a production build:

```bash
npm run build
npm start
```

## Configuration

Copy `.env.example` to `.env.local` (or set these in your host's dashboard):

| Variable        | Purpose                                                                 |
| --------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`  | Optional Postgres URL. If unset, history is kept in memory per process.  |
| `SITE_PASSWORD` | Optional. When set, visitors get an HTTP Basic Auth prompt. Username is ignored. |

> **Without `SITE_PASSWORD` this is an open proxy.** Anyone with the URL can route
> traffic through your server. Set a password before sharing a public link.

## Put it online

### Option A — Cloudflare quick tunnel (free, no account, instant)

This gives you a free `https://<random-words>.trycloudflare.com` URL that forwards
to your machine. It only lives while your PC and the tunnel are running.

```powershell
.\start-public.ps1 -Password "choose-a-strong-password"
```

The script builds the app, starts it on port 3300, opens the tunnel, and prints the
public URL. The URL and password are also written to
`%TEMP%\opencode\bare-proxy-run\`.

Stop everything:

```powershell
Get-Process node,cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
```

### Option B — Render (free, permanent while the free tier lasts)

A [`render.yaml`](render.yaml) blueprint is included.

1. Push this folder to a GitHub repository.
2. In Render: **New → Blueprint**, connect the repo, apply.
   Or **New → Web Service** with build `npm ci && npm run build`, start `npm start`,
   health check `/api/health`.
3. Add `SITE_PASSWORD` as an environment variable.
4. Open the generated `https://<name>.onrender.com` URL.

The free plan sleeps after ~15 minutes idle, so the first visit may take 30–60s.

### Option C — Vercel (free Hobby)

```bash
npx vercel
```

Add `SITE_PASSWORD` in the project settings. History falls back to memory because
serverless instances do not share state; add a Postgres URL (Neon/Supabase) in
`DATABASE_URL` if you want history to persist.

> Vercel's fair-use terms are not friendly to general-purpose proxy traffic. Read
> them before you push a lot of bandwidth through a Hobby deployment.

### Option D — Docker / VPS

```bash
docker build -t bare-proxy .
docker run -d -p 3300:3000 -e SITE_PASSWORD="choose-a-strong-password" bare-proxy
```

Put Caddy/Nginx/Cloudflare in front for TLS.

## Free (sub)domain options

The host above gives you a URL; these services give you a nicer hostname that you
can point at it (CNAME) or use with a tunnel:

| Service | What you get | How |
| --- | --- | --- |
| **is-a.dev** | `yourname.is-a.dev` | Open a PR to [is-a-dev/register](https://github.com/is-a-dev/register) with a JSON record pointing at your host. Reviewed in ~1–3 days. |
| **js.org** | `yourname.js.org` | PR to [js-org/js.org](https://github.com/js-org/js.org); for JavaScript projects. |
| **DuckDNS** | `yourname.duckdns.org` | Free account, instant, dynamic-DNS friendly. |
| **afraid.org** | Many shared subdomains | Free account; pick a public shared domain. |
| **No-IP** | `yourname.ddns.net` | Free account; confirm the hostname every 30 days. |
| **GitHub Student Pack** | Free `.me` (Namecheap), `.tech`, etc. for 1 year | Requires a verified student account. |
| **Cloudflare Tunnel** | Custom domain or `*.trycloudflare.com` | Free; no port forwarding. Named tunnels need a domain on Cloudflare. |

You cannot normally get a truly free *registered* TLD without a student/partner
promotion — free options are subdomains. Avoid "free domain" sites that ask for
payment details or appear in SEO spam; the services above are the established ones.

## How it works

- `/api/proxy?url=…` fetches a public HTTP(S) URL, follows up to five redirects,
  resolves DNS and rejects private/loopback ranges.
- HTML is rewritten so links, forms, CSS, images and `srcset` stay inside the proxy.
- CSS `url()` and `@import` references are proxied too.
- `/api/history` stores the last 60 document requests per session (Postgres or memory).

## Notes

- Some sites (logins, payments, DRM video, heavy bot detection) will not work in any
  HTML-rewriting proxy.
- Respect the terms of service of the sites you visit and the rules that apply to you.
