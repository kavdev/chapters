/**
 * The hub: one address for every machine that runs Chapters, such as `https://chapters.example.com`. Cloudflare
 * Access signs the owner in before a request gets here. `/` lists the machines, and `/<machine>/…` is passed to
 * that machine through its Workers VPC binding, with `/<machine>` taken off the path. The binding reaches the
 * machine's tunnel, which cloudflared keeps open from the machine, so no machine is reachable from the internet.
 *
 * A Worker can only use the bindings it was deployed with, so `chapters tunnel` deploys the hub again each time it
 * links or removes a machine. The list of machines comes with that deploy, in `MACHINES`.
 */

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

type Env = { MACHINES: Machine[] } & Record<string, unknown>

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

const PAGE_STYLE = `
:root { color-scheme: light dark; --bg: #fff; --fg: #1b1b1b; --soft: #6b6b6b; --line: #e4e4e4; --online: #15803d; --off: #9a9a9a; --warn: #b45309 }
@media (prefers-color-scheme: dark) { :root { --bg: #161616; --fg: #ececec; --soft: #9a9a9a; --line: #2c2c2c; --online: #4ade80; --off: #6b6b6b; --warn: #fbbf24 } }
* { box-sizing: border-box }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.5 system-ui, sans-serif }
main { max-width: 560px; margin: 0 auto; padding: 32px 16px }
h1 { font-size: 22px; margin: 0 0 4px }
p { margin: 0; color: var(--soft) }
ul { list-style: none; margin: 24px 0 0; padding: 0; border-top: 1px solid var(--line) }
li { border-bottom: 1px solid var(--line) }
a { display: flex; align-items: center; gap: 12px; padding: 14px 4px; color: inherit; text-decoration: none }
a:active { background: var(--line) }
.name { font-weight: 600; flex: 1 }
.state { font-size: 14px; color: var(--soft); display: flex; align-items: center; gap: 8px }
.dot { width: 8px; height: 8px; border-radius: 50% }
.online .dot { background: var(--online) }
.offline .dot { background: var(--off) }
.refused .dot { background: var(--warn) }
`

async function listPage(env: Env, request: Request): Promise<Response> {
    const machines = env.MACHINES
    const healths = await Promise.all(machines.map((machine) => healthOf(env, machine, request)))

    const rows = machines.map((machine, index) => {
        const health = healths[index] ?? "offline"
        const state = `<span class="state"><span class="dot"></span>${HEALTH_TEXT[health]}</span>`
        const name = `<span class="name">${escapeHtml(machine.name)}</span>`

        return `<li class="${health}"><a href="/${encodeURIComponent(machine.name)}/">${name}${state}</a></li>`
    })

    const body = machines.length
        ? `<ul>${rows.join("")}</ul>`
        : "<p>No machine is linked yet. Run <code>chapters tunnel</code> on one.</p>"
    const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Chapters</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
<main>
<h1>Chapters</h1>
<p>Your machines. An offline one has its tunnel or its server stopped.</p>
${body}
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

function plain(status: number, text: string): Response {
    return new Response(`${text}\n`, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } })
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url)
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
