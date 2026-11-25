import { describe, expect, it } from "vitest"

import { stackOf, type RawStack } from "./stacks"

describe("stackOf", () => {
    function listed(number: number, changes: Partial<RawStack["pull_requests"][number]> = {}) {
        return {
            number,
            state: "open",
            draft: false,
            merged_at: null,
            head: { ref: `feature/${number}` },
            ...changes,
        }
    }

    const raw: RawStack = {
        number: 40,
        open: true,
        base: { ref: "main" },
        pull_requests: [
            listed(1, { state: "closed", merged_at: "2026-11-20T00:00:00Z" }),
            listed(2),
            listed(3, { draft: true }),
            listed(4, { state: "closed" }),
        ],
    }
    const rollup = (state: string | null) => ({ nodes: [{ commit: { statusCheckRollup: state ? { state } : null } }] })
    const read = (number: number) => ({ number, title: `Title ${number}`, url: `https://example.test/${number}` })

    it("keeps the stack's order and tells a merged pull request from a closed one and a draft", () => {
        const stack = stackOf(raw, [], "owner/name")

        expect(stack.baseBranch).toBe("main")
        expect(stack.pullRequests.map((pullRequest) => pullRequest.state)).toEqual([
            "merged",
            "open",
            "draft",
            "closed",
        ])
    })

    it("adds what was read about each pull request, and leaves one that was not read unapproved", () => {
        const stack = stackOf(
            raw,
            [
                { ...read(2), reviewDecision: "APPROVED", mergeable: "MERGEABLE", commits: rollup("SUCCESS") },
                { ...read(3), reviewDecision: "CHANGES_REQUESTED", mergeable: "CONFLICTING", commits: rollup(null) },
            ],
            "owner/name",
        )
        const [, second, third, fourth] = stack.pullRequests

        expect(second).toMatchObject({ title: "Title 2", isApproved: true, hasConflicts: false, checks: "passed" })
        expect(third).toMatchObject({ hasChangesRequested: true, hasConflicts: true, checks: null })
        expect(fourth).toMatchObject({
            title: "Pull request #4",
            url: "https://github.com/owner/name/pull/4",
            isApproved: false,
            checks: null,
        })
    })
})
