import { describe, expect, it } from "vitest"

import { githubRetryTime, isGitHubLimit } from "./limit"

describe("isGitHubLimit", () => {
    it("knows both of GitHub's limits by what the command says", () => {
        expect(isGitHubLimit("GraphQL: API rate limit already exceeded for user ID 1.")).toBe(true)
        expect(isGitHubLimit("HTTP 403: You have exceeded a secondary rate limit.")).toBe(true)
        expect(isGitHubLimit("GraphQL: Could not resolve to a PullRequest with the number of 1.")).toBe(false)
    })
})

describe("githubRetryTime", () => {
    const now = 1_000_000

    it("is when the first used-up allowance is renewed", () => {
        const resources = {
            core: { remaining: 12, reset: 1_500 },
            graphql: { remaining: 0, reset: 2_000 },
            search: { remaining: 0, reset: 1_800 },
        }

        expect(githubRetryTime({ resources }, now)).toBe(1_800_000)
    })

    it("is a minute away when no allowance is used up, as with a burst GitHub refuses", () => {
        expect(githubRetryTime({ resources: { core: { remaining: 12, reset: 1_500 } } }, now)).toBe(now + 60_000)
    })
})
