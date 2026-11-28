/**
 * The hub: one address for every machine that runs Chapters, such as `https://chapters.example.com`. Cloudflare
 * Access signs the owner in before a request gets here. `/` lists the machines, and `/<machine>/…` is passed to
 * that machine through its Workers VPC binding, with `/<machine>` taken off the path. The binding reaches the
 * machine's tunnel, which cloudflared keeps open from the machine, so no machine is reachable from the internet.
 *
 * A Worker can only use the bindings it was deployed with, so `chapters tunnel` deploys the hub again each time it
 * links or removes a machine. The list of machines comes with that deploy, in `MACHINES`.
 *
 * The hub is also an app that installs on a phone's home screen: `/manifest.webmanifest` and the icons it names.
 * It opens on the list of machines, and every machine's pages are part of it.
 */

import { ICONS } from "./icons"

type Machine = {
    /** The machine's path on the hub: `boat` is at `/boat/`. */
    name: string
    /** The name of its Workers VPC binding in `env`. */
    binding: string
    /** The loopback port Chapters answers the tunnel on. */
    port: number
}

/** A Workers VPC service binding: fetch() goes through the machine's tunnel to the service's host and port. */
type VpcBinding = { fetch(request: Request): Promise<Response> }

/** `LOGO` is Chapters' logo, `src/web/public/logo.svg`, read when the hub is deployed. */
type Env = { MACHINES: Machine[]; LOGO: string } & Record<string, unknown>

/** How long the list waits for a machine to answer before showing it as offline. */
const HEALTH_TIMEOUT_MILLISECONDS = 3_000

function bindingOf(env: Env, machine: Machine): VpcBinding {
    return env[machine.binding] as VpcBinding
}

/**
 * Whether a request came from a page of the hub, or is a link opened from elsewhere. Every machine is under the
 * hub's one origin, and the browser sends the sign-in cookie with any request to it, so a request another site
 * started would arrive signed in. Browsers say where a request came from in headers a page can't set.
 */
function isFromHubPage(request: Request, hubOrigin: string): boolean {
    // A browser always sends the Origin of the page that opens a socket.
    if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
        return request.headers.get("origin") === hubOrigin
    }

    const site = request.headers.get("sec-fetch-site")
    if (site === "same-origin" || site === "none") {
        return true
    }

    // A link in a chat, an email or another site may open a page, which can't read anything back. Anything else
    // from another site is turned away: Chapters approves pull requests and posts on GitHub as the owner.
    return request.method === "GET" && request.headers.get("sec-fetch-mode") === "navigate"
}

function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)
}

type Health = "online" | "refused" | "offline"

/**
 * Asks a machine whether it's up, with the owner's sign-in token from this request, which the machine checks
 * like any other. A machine that refuses the token answers, but won't let the owner in either.
 */
async function healthOf(env: Env, machine: Machine, request: Request): Promise<Health> {
    const headers = new Headers()
    const token = request.headers.get("cf-access-jwt-assertion")
    if (token) {
        headers.set("cf-access-jwt-assertion", token)
    }

    try {
        const response = await bindingOf(env, machine).fetch(
            new Request(`http://127.0.0.1:${machine.port}/trpc/health`, {
                headers,
                signal: AbortSignal.timeout(HEALTH_TIMEOUT_MILLISECONDS),
            }),
        )

        return response.ok ? "online" : response.status === 403 ? "refused" : "offline"
    } catch {
        return "offline"
    }
}

const HEALTH_TEXT: Record<Health, string> = {
    online: "Online",
    refused: "Refuses your sign-in",
    offline: "Offline",
}

/** What to do about a machine that can't be opened, under its name. */
const HEALTH_DETAILS: Record<Health, string> = {
    online: "",
    refused: "Its Chapters server doesn't accept your Access sign-in. Run chapters tunnel status on it.",
    offline: "Its tunnel or its Chapters server is stopped. Run chapters tunnel status on it.",
}

/** The review list's look, with its colors from `src/web/global.css`. */
const PAGE_STYLE = `
:root {
    color-scheme: light dark;
    --chrome: #efeff0; --raised: #ffffff; --hover: #e9e9eb; --border: #e0e0e2;
    --text-strong: #1b1b1b; --text: #2f2f31; --muted: #5b5c5e; --success: #1d8a3d; --warning: #a35f00;
    --shadow-low: 0 3px 6px -2px rgb(0 0 0 / 2%), 0 1px 1px rgb(0 0 0 / 4%);
    --font-sans: "Inter Variable", "SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
    :root {
        --chrome: #09090a; --raised: #151617; --hover: #1a1b1d; --border: #232325;
        --text-strong: #fefffe; --text: #e2e3e5; --muted: #949597; --success: #26a544; --warning: #f2a33c;
    }
}
* { box-sizing: border-box }
body {
    margin: 0; background: var(--chrome); color: var(--text); font: 450 13px/1.5 var(--font-sans);
    -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
}
main { width: 100%; max-width: 760px; margin: 0 auto; padding: 32px 20px }
.logomark {
    display: inline-flex; align-items: center; gap: 8px; color: var(--text);
    font-size: 15px; font-weight: 600; letter-spacing: -0.01em; text-decoration: none;
}
.logomark img { display: block; border-radius: 5px }
h1 { margin: 28px 0 16px; color: var(--text-strong); font-size: 18px; font-weight: 600; letter-spacing: -0.012em }
ul { margin: 0; padding: 0; list-style: none }
li + li { margin-top: 6px }
.machine {
    display: flex; align-items: center; gap: 12px; padding: 12px 14px; color: inherit; text-decoration: none;
    border: 1px solid var(--border); border-radius: 8px; background: var(--raised); box-shadow: var(--shadow-low);
}
.machine:hover { background: var(--hover) }
.text { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0 }
.name { font-weight: 600 }
.details, .notice { color: var(--muted); font-size: 12px }
.state { display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: 12px; white-space: nowrap }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted) }
.online .dot { background: var(--success) }
.refused .dot { background: var(--warning) }
code { font-family: "SF Mono", Consolas, "Liberation Mono", monospace }
`

async function listPage(env: Env, request: Request): Promise<Response> {
    const machines = env.MACHINES
    const healths = await Promise.all(machines.map((machine) => healthOf(env, machine, request)))

    const rows = machines.map((machine, index) => {
        const health = healths[index] ?? "offline"
        const details = HEALTH_DETAILS[health] ? `<span class="details">${HEALTH_DETAILS[health]}</span>` : ""

        return `<li><a class="machine ${health}" href="/${encodeURIComponent(machine.name)}/">
<span class="text"><span class="name">${escapeHtml(machine.name)}</span>${details}</span>
<span class="state"><span class="dot"></span>${HEALTH_TEXT[health]}</span>
</a></li>`
    })

    const list = machines.length
        ? `<ul>${rows.join("")}</ul>`
        : '<p class="notice">No machine is linked yet. Run <code>chapters tunnel</code> on one.</p>'
    const logo = `data:image/svg+xml,${encodeURIComponent(env.LOGO)}`
    // A browser reads a manifest without cookies unless told to, and Access turns away a request without its own.
    const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#efeff0" />
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#09090a" />
<title>Chapters</title>
<link rel="icon" type="image/svg+xml" href="${logo}" />
<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials" />
<style>${PAGE_STYLE}</style>
</head>
<body>
<main>
<a class="logomark" href="/"><img src="${logo}" alt="" width="22" height="22" />Chapters</a>
<h1>Machines</h1>
${list}
</main>
</body>
</html>
`

    return new Response(page, {
        headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "frame-ancestors 'none'",
        },
    })
}

/** The color of the bar a phone draws above the app, as the page under it has: Chapters' dark pane. */
const THEME_COLOR = "#111212"

/** What installs the hub as an app. Nothing in it is about a machine. */
const MANIFEST = {
    id: "/",
    name: "Chapters",
    short_name: "Chapters",
    description: "Commit-by-commit code reviews, on every machine you've linked.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: THEME_COLOR,
    theme_color: THEME_COLOR,
    icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
}

/** The manifest or an icon, when the request is for one of them. They are the same for anyone signed in. */
function appFile(pathname: string): Response | null {
    if (pathname === "/manifest.webmanifest") {
        return new Response(JSON.stringify(MANIFEST), {
            headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" },
        })
    }

    const icon = ICONS[pathname]
    if (icon) {
        return new Response(
            Uint8Array.from(atob(icon), (character) => character.charCodeAt(0)),
            {
                headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
            },
        )
    }

    return null
}

function plain(status: number, text: string): Response {
    return new Response(`${text}\n`, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } })
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url)
        // The browser reads these by itself to install the app, not always as a page of the hub would, and they
        // say nothing of a machine. No machine's name has a dot, so they never stand in for one.
        const file = request.method === "GET" ? appFile(url.pathname) : null
        if (file) {
            return file
        }

        if (!isFromHubPage(request, url.origin)) {
            return plain(403, "This request came from another site, so the hub turned it away.")
        }

        if (url.pathname === "/") {
            return listPage(env, request)
        }

        const [, name = "", ...rest] = url.pathname.split("/")
        const machine = env.MACHINES.find((candidate) => candidate.name === name)
        if (!machine) {
            return plain(404, `No machine is linked as "${name}".`)
        }

        // The page's addresses are relative to its folder, so it has to be opened at `/<machine>/`.
        if (rest.length === 0) {
            return Response.redirect(`${url.origin}/${name}/${url.search}`, 308)
        }

        const target = `http://127.0.0.1:${machine.port}/${rest.join("/")}${url.search}`
        try {
            return await bindingOf(env, machine).fetch(new Request(target, request))
        } catch (error) {
            console.error(`Could not reach ${name}:`, error)

            return plain(502, `${name} didn't answer. Its tunnel or its Chapters server may be stopped.`)
        }
    },
}
