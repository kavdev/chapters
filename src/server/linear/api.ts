/** Where the user's Linear key is kept, and the one function every request to Linear goes through. */

import { readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { noteLimit, refuseWhileLimited } from "../limits"
import { dataDirectory } from "../paths"

import { ASK_LINEAR_AGAIN_AFTER_MILLISECONDS, isLinearLimit, type LinearAnswer } from "./limit"

/** Where Linear answers. `CHAPTERS_LINEAR_API` names another address, which is how Linear is stood in for. */
function linearApi(): string {
    return process.env.CHAPTERS_LINEAR_API ?? "https://api.linear.app/graphql"
}

function keyFile(): string {
    return join(dataDirectory(), "linear-key")
}

/** The user's Linear personal API key, or null when Linear has not been connected. */
export async function readLinearKey(): Promise<string | null> {
    try {
        return (await readFile(keyFile(), "utf8")).trim() || null
    } catch {
        return null
    }
}

export async function saveLinearKey(key: string): Promise<void> {
    await writeFile(keyFile(), `${key.trim()}\n`, { mode: 0o600 })
}

export async function removeLinearKey(): Promise<void> {
    await rm(keyFile(), { force: true })
}

/**
 * Sends one GraphQL request to Linear with a personal API key, and throws when Linear refuses it. Once Linear
 * says the key's limit is reached, nothing is sent for a minute, and each request in that time fails at once.
 */
export async function request<Result>(
    key: string,
    query: string,
    variables: Record<string, unknown>,
): Promise<Result> {
    refuseWhileLimited("linear")

    const response = await fetch(linearApi(), {
        method: "POST",
        // A personal API key goes in the header as it is, without the "Bearer" an OAuth token takes.
        headers: { "Content-Type": "application/json", Authorization: key },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(20_000),
    })
    const payload = (await response.json()) as LinearAnswer<Result>

    if (isLinearLimit(response.status, payload.errors)) {
        throw noteLimit("linear", Date.now() + ASK_LINEAR_AGAIN_AFTER_MILLISECONDS)
    }
    if (!response.ok || payload.errors?.length || !payload.data) {
        const detail = payload.errors?.map((error) => error.message).join("; ") ?? `HTTP ${response.status}`
        throw new Error(`Linear refused the request. ${detail}`)
    }

    return payload.data
}

/** The name of the account a key belongs to. Used to check a key before it is stored. */
export async function linearAccountName(key: string): Promise<string> {
    const data = await request<{ viewer: { name: string } }>(key, "query { viewer { name } }", {})

    return data.viewer.name
}
