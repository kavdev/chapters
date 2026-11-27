import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

/** The checkout this server runs from: where `prisma/`, `dist/` and `node_modules/` live. */
export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")

/** Where the built page is written by `vite build` and served from. */
export const webBuildDirectory = join(projectRoot, "dist", "web")

/** Where the database, the access token and the server log are kept. */
export function dataDirectory(): string {
    const override = process.env.CHAPTERS_DATA_DIR
    if (override) {
        return resolve(override)
    }

    const dataHome = process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share")

    return join(dataHome, "chapters")
}

function databaseFile(): string {
    return join(dataDirectory(), "chapters.db")
}

export function databaseUrl(): string {
    return `file:${databaseFile()}`
}

export function tokenFile(): string {
    return join(dataDirectory(), "token")
}

export function serverLogFile(): string {
    return join(dataDirectory(), "server.log")
}

/** What `chapters tunnel` saved: this machine's name on the hub, and whose sign-in it lets in. */
export function tunnelSettingsFile(): string {
    return join(dataDirectory(), "tunnel.json")
}

/** The token cloudflared connects this machine's tunnel with. */
export function tunnelTokenFile(): string {
    return join(dataDirectory(), "tunnel-token")
}

const DEFAULT_PORT = 4517

/**
 * The name the review links use. Browsers and operating systems resolve every name under `.localhost` to this
 * machine by themselves, so it needs no hosts file entry and no DNS, and it reads better than an IP address.
 */
export const LINK_HOST = "chapters.localhost"

export function serverPort(): number {
    const configured = Number(process.env.CHAPTERS_PORT)

    return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_PORT
}
