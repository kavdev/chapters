/**
 * What the page is told by the script that loaded it: the server's address, which through the hub includes the
 * machine's path, and which build of the page it is. The review is named in the address, after the `#`.
 *
 * The page holds no token. Its requests are let in by their origin and the browser's cookie, which its scripts
 * can't read.
 */
type Runtime = {
    serverUrl?: string
    buildId?: string
}

declare global {
    interface Window {
        __CHAPTERS__?: Runtime
    }
}

const provided = window.__CHAPTERS__ ?? {}
const fragment = new URLSearchParams(window.location.hash.slice(1))

export const runtime = {
    serverUrl: provided.serverUrl ?? window.location.origin,
    reviewId: fragment.get("review"),
    buildId: provided.buildId ?? "development",
}
