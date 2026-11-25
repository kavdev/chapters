/**
 * Telling that GitHub's request limit is reached, and when it lifts. The one call to the GitHub CLI in `cli.ts`
 * uses this to stop asking until then.
 */

import { runGitHubCli } from "../git/run"
import { dataDirectory } from "../paths"

/** How long GitHub is left alone after refusing a request, when it does not say until when. */
const ASK_GITHUB_AGAIN_AFTER_MILLISECONDS = 60_000

/** Whether the GitHub CLI failed because the account's allowance of requests is used up. */
export function isGitHubLimit(output: string): boolean {
    return /rate limit/i.test(output)
}

/** What `gh api rate_limit` prints: each of GitHub's allowances with what is left of it and when it is renewed. */
export type RawRateLimit = { resources: Record<string, { remaining: number; reset: number }> }

/**
 * When GitHub can be asked again: when the first of its used-up allowances is renewed. GitHub also refuses a
 * burst of requests while every allowance has room left, and says nothing about until when; then it is a minute.
 */
export function githubRetryTime(rateLimit: RawRateLimit, now: number): number {
    const renewals = Object.values(rateLimit.resources)
        .filter((resource) => resource.remaining === 0 && resource.reset * 1000 > now)
        .map((resource) => resource.reset * 1000)

    return renewals.length > 0 ? Math.min(...renewals) : now + ASK_GITHUB_AGAIN_AFTER_MILLISECONDS
}

export async function readGitHubRetryTime(): Promise<number> {
    const now = Date.now()
    try {
        // Asking for the allowances does not count against them.
        const output = await runGitHubCli(dataDirectory(), ["api", "rate_limit"])

        return githubRetryTime(JSON.parse(output) as RawRateLimit, now)
    } catch {
        return now + ASK_GITHUB_AGAIN_AFTER_MILLISECONDS
    }
}
