/**
 * The check every request from the hub passes before it reaches anything. Cloudflare Access signs the owner in
 * at the hub and adds a token to each request it lets through. Chapters checks the token itself: it is signed
 * with the Access team's keys, is for the hub's application, hasn't expired, and names the owner's email. So a
 * mistake in the Access setup, or a hub deployed without Access in front of it, still lets no one else in.
 *
 * Cloudflare documents the check: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
 */

import { createPublicKey, verify, type JsonWebKey, type KeyObject } from "node:crypto"
import type { IncomingMessage } from "node:http"

/** The header Access adds to each request it lets through, holding the signed-in person's token. */
const TOKEN_HEADER = "cf-access-jwt-assertion"

/** The cookie the browser keeps the same token in after signing in. */
const TOKEN_COOKIE = "CF_Authorization"

/** A token signed with a key that isn't known yet fetches the team's keys again, but at most this often. */
const KEY_FETCH_INTERVAL_MILLISECONDS = 60_000

/** How far this machine's clock may be from Cloudflare's. */
const CLOCK_SKEW_SECONDS = 60

type AccessSettings = { teamDomain: string; audience: string; email: string }

type TokenHeader = { alg?: unknown; kid?: unknown }
type TokenClaims = { aud?: unknown; iss?: unknown; exp?: unknown; nbf?: unknown; email?: unknown }

/** Says why a request is refused, or null when its token lets it in. */
export type AccessCheck = (request: IncomingMessage) => Promise<string | null>

function tokenOf(request: IncomingMessage): string | null {
    const header = request.headers[TOKEN_HEADER]
    if (typeof header === "string" && header) {
        return header
    }

    for (const cookie of (request.headers.cookie ?? "").split(";")) {
        const [name, ...value] = cookie.trim().split("=")
        if (name === TOKEN_COOKIE && value.length > 0) {
            return value.join("=")
        }
    }

    return null
}

function decodePart<Part>(part: string): Part | null {
    try {
        const decoded: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"))

        return decoded !== null && typeof decoded === "object" ? (decoded as Part) : null
    } catch {
        return null
    }
}

export function createAccessCheck(settings: AccessSettings): AccessCheck {
    const issuer = `https://${settings.teamDomain}`
    const email = settings.email.toLowerCase()

    let keys = new Map<string, KeyObject>()
    let lastFetchAt = 0
    let fetching: Promise<void> | null = null

    /** Fetches the public keys the team signs tokens with. Cloudflare rotates them every six weeks or so. */
    async function fetchKeys(): Promise<void> {
        lastFetchAt = Date.now()
        try {
            const response = await fetch(`${issuer}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10_000) })
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`)
            }

            const body = (await response.json()) as { keys?: (JsonWebKey & { kid?: string })[] }
            const fetched = new Map<string, KeyObject>()
            for (const key of body.keys ?? []) {
                if (key.kid && key.kty === "RSA") {
                    fetched.set(key.kid, createPublicKey({ key, format: "jwk" }))
                }
            }
            keys = fetched
        } catch (error) {
            console.error(`Could not fetch the Access signing keys from ${issuer}:`, error)
        }
    }

    async function keyFor(keyId: string): Promise<KeyObject | null> {
        if (!keys.has(keyId) && Date.now() - lastFetchAt > KEY_FETCH_INTERVAL_MILLISECONDS) {
            fetching ??= fetchKeys().finally(() => {
                fetching = null
            })
            await fetching
        }

        return keys.get(keyId) ?? null
    }

    return async (request) => {
        const token = tokenOf(request)
        if (!token) {
            return "no Access token"
        }

        const [headerPart = "", claimsPart = "", signaturePart = "", ...extra] = token.split(".")
        const header = decodePart<TokenHeader>(headerPart)
        const claims = decodePart<TokenClaims>(claimsPart)
        if (!header || !claims || !signaturePart || extra.length > 0) {
            return "a malformed Access token"
        }

        // Access signs with RS256. Taking the algorithm the token names would let a forged one choose a weak one.
        if (header.alg !== "RS256" || typeof header.kid !== "string") {
            return "an Access token not signed with RS256"
        }

        const key = await keyFor(header.kid)
        if (!key) {
            return "an Access token signed with an unknown key"
        }

        const signed = Buffer.from(`${headerPart}.${claimsPart}`)
        if (!verify("RSA-SHA256", signed, key, Buffer.from(signaturePart, "base64url"))) {
            return "an Access token with a bad signature"
        }

        const now = Date.now() / 1000
        const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
        if (claims.iss !== issuer || !audiences.includes(settings.audience)) {
            return "an Access token for another team or application"
        }
        if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_SECONDS < now) {
            return "an expired Access token"
        }
        if (typeof claims.nbf === "number" && claims.nbf - CLOCK_SKEW_SECONDS > now) {
            return "an Access token that isn't valid yet"
        }
        if (typeof claims.email !== "string" || claims.email.toLowerCase() !== email) {
            return "an Access token for someone else"
        }

        return null
    }
}
