import { createReadStream } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { extname, join, normalize, sep } from "node:path"

import { createHTTPHandler } from "@trpc/server/adapters/standalone"
import { applyWSSHandler } from "@trpc/server/adapters/ws"
import { WebSocketServer } from "ws"

import { GITHUB_ATTACHMENT_PATH } from "../shared/pullRequest"

import { createAccessCheck } from "./access"
import { hasBrowserCookie, hasToken, isValidSignInCode, SIGN_IN_PATH, signInCookie } from "./browserAccess"
import { serveGitHubAttachment } from "./githubAttachments"
import { LINK_HOST, webBuildDirectory } from "./paths"
import type { AppRouter } from "./router"
import { runDirectory, SCREEN_IMAGE_PATH } from "./screens/files"
import type { TunnelSettings } from "./tunnel"

/** The most one message on the event stream's socket may hold. A page only sends what it subscribes to. */
const MAX_SOCKET_MESSAGE_BYTES = 64 * 1024

const CONTENT_TYPES: Record<string, string> = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".wasm": "application/wasm",
    ".woff2": "font/woff2",
}

type ManifestEntry = { file: string; css?: string[]; isEntry?: boolean }

/** The built page's entry script and stylesheets, read from Vite's manifest. Null before the first build. */
export async function readWebBuild(): Promise<{ script: string; styles: string[] } | null> {
    try {
        const manifestText = await readFile(join(webBuildDirectory, ".vite", "manifest.json"), "utf8")
        const manifest = JSON.parse(manifestText) as Record<string, ManifestEntry>
        const entry = Object.values(manifest).find((candidate) => candidate.isEntry)

        return entry ? { script: entry.file, styles: entry.css ?? [] } : null
    } catch {
        return null
    }
}

/**
 * The script a page loads to start the app. It works out the server's address from its own URL, then adds the
 * built stylesheets and the entry module to the page. The address keeps the script's folder, because from away
 * the server sits under the machine's path on the hub (`/boat/boot.js`).
 */
function bootScript(build: { script: string; styles: string[] }): string {
    return `(() => {
    // The folder's address, without the slash it ends in.
    const serverUrl = new URL(".", document.currentScript.src).href.slice(0, -1)
    window.__CHAPTERS__ = { ...(window.__CHAPTERS__ ?? {}), serverUrl, buildId: ${JSON.stringify(build.script)} }

    for (const style of ${JSON.stringify(build.styles)}) {
        const link = document.createElement("link")
        link.rel = "stylesheet"
        link.href = serverUrl + "/" + style
        document.head.append(link)
    }

    const script = document.createElement("script")
    script.type = "module"
    script.crossOrigin = "anonymous"
    script.src = serverUrl + "/" + ${JSON.stringify(build.script)}
    document.head.append(script)
})()
`
}

/**
 * The page a browser opens. Its addresses are relative, so they also work under the machine's path on the hub.
 * Through the hub it is also a page of the app the hub installs on a phone, so it links the hub's manifest, which
 * is at the root of the hub's address. A browser reads a manifest without cookies unless told to, and Access turns
 * away a request without its own.
 */
function browserPage(isThroughHub: boolean): string {
    const manifest = isThroughHub
        ? `\n        <link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials" />`
        : ""

    return `<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#fafafb" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#111212" />
        <title>Chapters</title>
        <link rel="icon" type="image/png" sizes="64x64" href="favicon.png" />
        <link rel="icon" type="image/svg+xml" href="logo.svg" />${manifest}
    </head>
    <body>
        <div id="root"></div>
        <script src="boot.js"></script>
    </body>
</html>
`
}

const NOT_BUILT_SCRIPT = `document.getElementById("root").textContent =
    "Chapters has not been built yet. Run \\"npm run build\\" in its checkout, then reload."
`

/**
 * What the page may load: its own files, pictures and videos from anywhere, and Loom's player. Its scripts are
 * only its own, and it connects only to its own server.
 */
function pagePolicy(socketOrigin: string): string {
    return [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "media-src 'self' blob: https:",
        "font-src 'self' data:",
        `connect-src 'self' ${socketOrigin}`,
        "worker-src 'self' blob:",
        "frame-src https://www.loom.com",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
    ].join("; ")
}

function send(response: ServerResponse, status: number, contentType: string, body: string): void {
    response.writeHead(status, { "Content-Type": contentType, "Cache-Control": "no-store" })
    response.end(body)
}

/**
 * A screenshot of one of a commit's screens, from its run's directory. The address is matched against a strict
 * pattern before any file is read, so it can only name a screenshot inside a run's directory. A run never writes
 * the same name twice, so the screenshot can be cached for good.
 */
async function serveScreenImage(runId: string, name: string, response: ServerResponse): Promise<void> {
    const filePath = join(runDirectory(runId), name)
    try {
        const details = await stat(filePath)
        response.writeHead(200, {
            "Content-Type": CONTENT_TYPES[".png"] as string,
            "Content-Length": details.size,
            "Cache-Control": "private, max-age=31536000, immutable",
        })
        createReadStream(filePath).pipe(response)
    } catch {
        send(response, 404, "text/plain", "Not found")
    }
}

async function serveBuiltFile(requestPath: string, response: ServerResponse): Promise<void> {
    const filePath = normalize(join(webBuildDirectory, requestPath))
    // The page is the one browserPage writes. Vite's own index.html is only for development.
    if (!filePath.startsWith(webBuildDirectory + sep) || extname(filePath) === ".html") {
        send(response, 403, "text/plain", "Forbidden")
        return
    }

    try {
        const details = await stat(filePath)
        if (!details.isFile()) {
            throw new Error("not a file")
        }

        response.writeHead(200, {
            "Content-Type": CONTENT_TYPES[extname(filePath)] ?? "application/octet-stream",
            "Content-Length": details.size,
            // Built files have a content hash in their name, so a given URL never changes.
            "Cache-Control": "public, max-age=31536000, immutable",
        })
        createReadStream(filePath).pipe(response)
    } catch {
        send(response, 404, "text/plain", "Not found")
    }
}

export type AppServerOptions = {
    router: AppRouter
    token: string
    port: number
    /**
     * Set for the server the tunnel reaches, on its own port. Every request to it comes from the hub, and it lets
     * one in only with the owner's Access sign-in and only from a page of the hub. Requests from this machine go
     * to the other server, so nothing that arrives here passes for one of them.
     */
    tunnel?: TunnelSettings
}

export function createAppServer(options: AppServerOptions): Server {
    const tunnel = options.tunnel
    const checkAccess = tunnel ? createAccessCheck(tunnel) : null
    const hubOrigin = tunnel ? new URL(tunnel.hubUrl).origin : null

    // The hub reaches the server by its address, and only a browser on this machine uses the link name.
    const hostNames = tunnel ? ["127.0.0.1", "localhost"] : ["127.0.0.1", "localhost", LINK_HOST]
    const allowedHosts = new Set(hostNames.map((hostName) => `${hostName}:${options.port}`))

    /**
     * Whether a request comes from the page's own scripts. A browser marks a request a page makes to its own
     * origin, and a page can't set or fake these headers, so another site's page can't pass for this one. Only
     * a script's fetch is let in: an <img> in a pull request's text is marked as an image, not as a fetch. A
     * program that isn't a browser can send any header, which is why a page on this machine also needs the
     * browser's cookie. Through the tunnel, the owner's Access sign-in has already been checked.
     */
    function isFromOwnPage(request: IncomingMessage): boolean {
        const isPageFetch =
            request.headers["sec-fetch-site"] === "same-origin" && request.headers["sec-fetch-dest"] === "empty"

        return isPageFetch && (tunnel !== undefined || hasBrowserCookie(request, options.token, options.port))
    }

    /**
     * Whether a socket comes from the page. A browser states the origin of the page that opens a socket, and a
     * page can't fake it. From the tunnel, the page's origin is the hub's, not the address the hub reached the
     * server by.
     */
    function isSocketFromOwnPage(request: IncomingMessage): boolean {
        if (tunnel) {
            return request.headers.origin === hubOrigin
        }

        return (
            request.headers.origin === `http://${request.headers.host ?? ""}` &&
            hasBrowserCookie(request, options.token, options.port)
        )
    }

    const handleApi = createHTTPHandler({
        router: options.router,
        basePath: "/trpc/",
        createContext: ({ req }) => ({
            // The command line is no page, and presents the access token instead. The tunnel doesn't take it.
            isAuthorized: isFromOwnPage(req) || (tunnel === undefined && hasToken(req, options.token)),
        }),
        onError: ({ error, path }) => {
            if (error.code === "INTERNAL_SERVER_ERROR") {
                console.error(`Error in ${path ?? "request"}:`, error)
            }
        },
    })

    /**
     * The event stream of each open page. It travels over a socket and not as a long request, because a browser
     * gives an address six connections for requests, shared by all of its tabs: six tabs that each held one for
     * their stream left none for anything else, and no page could load. A browser counts sockets apart from
     * those six.
     */
    const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_SOCKET_MESSAGE_BYTES })
    applyWSSHandler({
        wss: sockets,
        router: options.router,
        // Only a socket from the page is opened (see the upgrade below).
        createContext: ({ req }) => ({ isAuthorized: isSocketFromOwnPage(req) }),
        // A ping keeps an idle socket open, and a socket that does not answer one is closed.
        keepAlive: { enabled: true, pingMs: 15_000, pongWaitMs: 10_000 },
        onError: ({ error, path }) => {
            if (error.code === "INTERNAL_SERVER_ERROR") {
                console.error(`Error in ${path ?? "socket"}:`, error)
            }
        },
    })

    function handle(request: IncomingMessage, response: ServerResponse): void {
        // No header lets another origin read an answer: the only pages are the server's own, at its origin.
        const url = new URL(request.url ?? "/", "http://localhost")
        let path: string
        try {
            path = decodeURIComponent(url.pathname)
        } catch {
            send(response, 400, "text/plain", "Bad request")
            return
        }
        const screenImage = SCREEN_IMAGE_PATH.exec(path)

        if (path.startsWith("/trpc/")) {
            handleApi(request, response)
        } else if (path === GITHUB_ATTACHMENT_PATH) {
            // An attachment is asked for by an <img> or a <video>, which can't set a header: the page's own origin
            // vouches for it, with the browser's cookie on this machine.
            const isFromPage =
                request.headers["sec-fetch-site"] === "same-origin" &&
                (tunnel !== undefined || hasBrowserCookie(request, options.token, options.port))
            if (!isFromPage) {
                send(response, 403, "text/plain", "Forbidden")
                return
            }

            void serveGitHubAttachment(url.searchParams.get("url") ?? "", request, response)
        } else if (path === SIGN_IN_PATH && !tunnel) {
            // A link's code gives the browser its cookie, and the browser goes on to the page, keeping the
            // review named after the `#`. A code that has expired gives nothing, and the page says what to do.
            if (isValidSignInCode(options.token, url.searchParams.get("code") ?? "")) {
                response.setHeader("Set-Cookie", signInCookie(options.token, options.port))
            }
            response.writeHead(303, { Location: "./", "Cache-Control": "no-store" })
            response.end()
        } else if (screenImage) {
            // Asked for by an <img>, like an attachment, so it is vouched for the same way.
            const isFromPage =
                request.headers["sec-fetch-site"] === "same-origin" &&
                (tunnel !== undefined || hasBrowserCookie(request, options.token, options.port))
            if (!isFromPage) {
                send(response, 403, "text/plain", "Forbidden")
                return
            }

            void serveScreenImage(screenImage[1] as string, screenImage[2] as string, response)
        } else if (path === "/boot.js") {
            void readWebBuild().then((build) => {
                send(response, 200, CONTENT_TYPES[".js"] as string, build ? bootScript(build) : NOT_BUILT_SCRIPT)
            })
        } else if (path === "/" || path === "/index.html") {
            const socketOrigin = hubOrigin ? hubOrigin.replace(/^http/, "ws") : `ws://${request.headers.host ?? ""}`
            response.setHeader("Content-Security-Policy", pagePolicy(socketOrigin))
            send(response, 200, CONTENT_TYPES[".html"] as string, browserPage(tunnel !== undefined))
        } else if (path === "/favicon.ico") {
            // Browsers ask for this path by themselves. The icon is a PNG, which they accept under this name.
            void serveBuiltFile("/favicon.png", response)
        } else {
            void serveBuiltFile(path, response)
        }
    }

    const server = createServer((request: IncomingMessage, response: ServerResponse) => {
        // Nothing the server answers may be shown inside another site's frame, where that site could lead the
        // user into clicking things in it. Nor does a page tell another site where it was.
        response.setHeader("Content-Security-Policy", "frame-ancestors 'none'")
        response.setHeader("X-Frame-Options", "DENY")
        response.setHeader("Referrer-Policy", "no-referrer")
        // Nor may another site load anything from it, such as boot.js as a script of its own.
        response.setHeader("Cross-Origin-Resource-Policy", "same-origin")

        // The server only listens on the loopback address. Checking the Host header as well stops a website from
        // reaching it through a domain name it has pointed at 127.0.0.1.
        if (!allowedHosts.has(request.headers.host ?? "")) {
            send(response, 403, "text/plain", "Forbidden")
            return
        }

        if (!checkAccess) {
            handle(request, response)
            return
        }

        void checkAccess(request).then((refusal) => {
            if (refusal) {
                console.warn(`Refused ${request.method} ${request.url} from the tunnel: ${refusal}.`)
                send(response, 403, "text/plain", "Forbidden")
            } else {
                handle(request, response)
            }
        })
    })

    server.on("upgrade", (request, socket, head) => {
        const path = new URL(request.url ?? "/", "http://localhost").pathname
        // The same check of the Host header as for a request, and only the API is reached by socket.
        if (!allowedHosts.has(request.headers.host ?? "") || path !== "/trpc") {
            socket.destroy()
            return
        }

        // A socket that isn't the page's is turned away before it is opened.
        const accept = (): void => {
            if (!isSocketFromOwnPage(request)) {
                socket.end("HTTP/1.1 403 Forbidden\r\n\r\n")
                return
            }

            sockets.handleUpgrade(request, socket, head, (webSocket) => sockets.emit("connection", webSocket, request))
        }
        if (!checkAccess) {
            accept()
            return
        }

        void checkAccess(request).then((refusal) => {
            if (refusal) {
                console.warn(`Refused a socket from the tunnel: ${refusal}.`)
                socket.end("HTTP/1.1 403 Forbidden\r\n\r\n")
            } else {
                accept()
            }
        })
    })

    return server
}
