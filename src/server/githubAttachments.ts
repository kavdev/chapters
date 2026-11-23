import type { IncomingMessage, ServerResponse } from "node:http"
import { Readable } from "node:stream"
import type { ReadableStream as WebReadableStream } from "node:stream/web"

import { isGitHubAttachment } from "../shared/pullRequest"

import { runGitHubCli } from "./git/run"
import { dataDirectory } from "./paths"

/**
 * The kinds of attachment passed on: pictures and videos. SVG is left out, since opened by its address it is a
 * document that can run scripts, and so is every other kind of file, which the page has no way to show.
 */
const PASSED_ON_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
    "video/mp4",
    "video/quicktime",
    "video/webm",
])

const TOKEN_FRESH_MILLISECONDS = 10 * 60_000
/** How long GitHub's store has to start answering a request for a file. */
const ANSWER_TIMEOUT_MILLISECONDS = 30_000
/** GitHub signs an attachment's address for five minutes. It is asked for again a little before that. */
const ADDRESS_FRESH_MILLISECONDS = 4 * 60_000

let token: { readAt: number; value: Promise<string> } | undefined

/** The GitHub CLI's own token, asked for at most every ten minutes. */
function readToken(): Promise<string> {
    if (!token || Date.now() - token.readAt > TOKEN_FRESH_MILLISECONDS) {
        const value = runGitHubCli(dataDirectory(), ["auth", "token"]).then((output) => output.trim())
        token = { readAt: Date.now(), value }
        value.catch(() => (token = undefined))
    }

    return token.value
}

/** Whether a redirect leads to where GitHub keeps attachments. The token is never sent there. */
function isAttachmentStore(url: string): boolean {
    const { protocol, hostname } = new URL(url)

    return (
        protocol === "https:" && (hostname.endsWith(".amazonaws.com") || hostname.endsWith(".githubusercontent.com"))
    )
}

const signedAddresses = new Map<string, { readAt: number; address: string }>()

/**
 * The short-lived signed address GitHub redirects a signed-in user to for an attachment, or null when it gives
 * none. A video is asked for many times while it plays, a piece at a time, so the address is kept until it is
 * about to run out.
 */
async function signedAddressOf(url: string): Promise<string | null> {
    const known = signedAddresses.get(url)
    if (known && Date.now() - known.readAt < ADDRESS_FRESH_MILLISECONDS) {
        return known.address
    }

    const response = await fetch(url, {
        headers: { Authorization: `token ${await readToken()}` },
        redirect: "manual",
        signal: AbortSignal.timeout(20_000),
    })
    const location = response.headers.get("location")
    if (response.status < 300 || response.status >= 400 || !location || !isAttachmentStore(location)) {
        return null
    }

    signedAddresses.set(url, { readAt: Date.now(), address: location })

    return location
}

function refuse(response: ServerResponse): void {
    response.writeHead(404, { "Content-Type": "text/plain", "Cache-Control": "no-store" })
    response.end("Not found")
}

/**
 * Answers a request for a picture or a video attached to a pull request or an issue on GitHub. In a private
 * repository such a file is only given to a signed-in user, so a page can't load it by its address, and this
 * loads it with the GitHub CLI's login instead.
 *
 * The token goes to github.com alone, and only for an address that is an attachment. GitHub answers with a
 * redirect to a signed address, which is fetched without the token and passed through as it comes. A request for
 * a part of the file, as a video player makes to seek, is passed on as such.
 */
export async function serveGitHubAttachment(
    url: string,
    request: IncomingMessage,
    response: ServerResponse,
): Promise<void> {
    try {
        const address = isGitHubAttachment(url) ? await signedAddressOf(url) : null
        if (!address) {
            refuse(response)
            return
        }

        const range = request.headers.range
        // The time limit is on GitHub starting to answer, not on the file coming through. A video is held open
        // for as long as its player wants, and a limit on that would cut it off in the middle.
        const upstreamRequest = new AbortController()
        const answerTimer = setTimeout(() => upstreamRequest.abort(), ANSWER_TIMEOUT_MILLISECONDS)
        const upstream = await fetch(address, {
            headers: range ? { Range: range } : {},
            signal: upstreamRequest.signal,
        }).finally(() => clearTimeout(answerTimer))

        const contentType = (upstream.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? ""
        if (!upstream.ok || !upstream.body || !PASSED_ON_TYPES.has(contentType)) {
            // An address that stopped working is not offered again.
            signedAddresses.delete(url)
            upstreamRequest.abort()
            refuse(response)
            return
        }

        const headers: Record<string, string> = {
            "Content-Type": contentType,
            "Accept-Ranges": "bytes",
            // An attachment never changes, but it is the reader's alone to see.
            "Cache-Control": "private, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            // Should the address be opened as a page of its own, nothing in it may run.
            "Content-Security-Policy": "default-src 'none'; sandbox",
        }
        for (const name of ["content-length", "content-range"]) {
            const value = upstream.headers.get(name)
            if (value) {
                headers[name] = value
            }
        }

        const file = Readable.fromWeb(upstream.body as WebReadableStream<Uint8Array>)
        // The stream fails when either end goes away: the reader, who stops a video or leaves the page, or
        // GitHub. A stream's failure that nobody listens for stops the whole server, so this one is listened for.
        file.on("error", () => response.destroy())
        response.on("close", () => upstreamRequest.abort())

        response.writeHead(upstream.status, headers)
        file.pipe(response)
    } catch {
        if (response.headersSent) {
            response.destroy()
        } else {
            refuse(response)
        }
    }
}
