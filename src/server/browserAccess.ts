import { createHmac, timingSafeEqual } from "node:crypto"
import type { IncomingMessage } from "node:http"

/**
 * How a browser on this machine is let in. Any program on the machine can reach the server, and can send any
 * header it likes, so a request needs a secret: the command line sends the access token, and a browser sends a
 * cookie. A browser gets the cookie from a link that `chapters open` prints, whose code is good for a day. The
 * cookie is made from the token without being the token, and the page's scripts can't read it.
 */
/** Where a link's code is swapped for the cookie. */
export const SIGN_IN_PATH = "/sign-in"

const CODE_LIFETIME_MILLISECONDS = 24 * 60 * 60_000

/** As long as a browser keeps a cookie: 400 days. */
const COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60

function signature(token: string, text: string): string {
    return createHmac("sha256", token).update(text).digest("base64url")
}

function isSame(given: string, expected: string): boolean {
    const givenBytes = Buffer.from(given)
    const expectedBytes = Buffer.from(expected)

    return givenBytes.length === expectedBytes.length && timingSafeEqual(givenBytes, expectedBytes)
}

/** The code a link carries, which lets a browser in until the next day. */
export function signInCode(token: string, now = Date.now()): string {
    const expires = Math.floor((now + CODE_LIFETIME_MILLISECONDS) / 1000).toString(36)

    return `${expires}.${signature(token, `sign-in ${expires}`)}`
}

export function isValidSignInCode(token: string, code: string, now = Date.now()): boolean {
    const [expires = "", given = ""] = code.split(".")
    const expiresAt = Number.parseInt(expires, 36) * 1000

    return Number.isFinite(expiresAt) && expiresAt > now && isSame(given, signature(token, `sign-in ${expires}`))
}

/** The link to a place in the app, with a code that lets a browser in: `/sign-in?code=…#review=…`. */
export function signInLink(serverUrl: string, token: string, fragment: string): string {
    return `${serverUrl}${SIGN_IN_PATH}?code=${signInCode(token)}#${fragment}`
}

function browserSecret(token: string): string {
    return signature(token, "browser")
}

/**
 * The cookie's name. A browser sends a cookie to every port of its host, so two servers on one host would
 * otherwise overwrite each other's.
 */
function cookieName(port: number): string {
    return `chapters-${port}`
}

/** The header that gives a browser the cookie. */
export function signInCookie(token: string, port: number): string {
    return `${cookieName(port)}=${browserSecret(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}`
}

/**
 * Whether the request carries the cookie a link gave this browser. Every cookie of that name is checked: a server
 * on another port of the host can set one too, for a narrower path, and the browser sends that one first.
 */
export function hasBrowserCookie(request: IncomingMessage, token: string, port: number): boolean {
    const prefix = `${cookieName(port)}=`
    const secret = browserSecret(token)

    return (request.headers.cookie ?? "")
        .split(";")
        .map((cookie) => cookie.trim())
        .some((cookie) => cookie.startsWith(prefix) && isSame(cookie.slice(prefix.length), secret))
}

/**
 * The server's answer to the command line's challenge, which shows that it holds the token without sending it.
 * The command line sends the token only to a server that answers right, and not to another program that took the
 * port while Chapters was down. Nothing a link or the cookie holds can be made from an answer.
 */
export function challengeAnswer(token: string, challenge: string): string {
    return signature(token, `challenge ${challenge}`)
}

/** Whether the request carries the access token, as the command line sends it. */
export function hasToken(request: IncomingMessage, token: string): boolean {
    const given = request.headers["x-chapters-token"]

    return typeof given === "string" && isSame(given, token)
}
