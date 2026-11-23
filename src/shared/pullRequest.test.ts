import { describe, expect, it } from "vitest"

import {
    isApproved,
    worstCheckState,
    type CheckState,
    type PullRequestCheck,
    type PullRequestOverview,
} from "./pullRequest"

function check(state: CheckState): PullRequestCheck {
    return { name: `${state} check`, workflow: null, state, url: null }
}

function pullRequest(changes: Partial<PullRequestOverview> = {}): PullRequestOverview {
    return {
        number: 12,
        title: "Added a thing.",
        url: "https://github.com/owner/name/pull/12",
        repository: "owner/name",
        body: "",
        author: "someone",
        isApprovedByViewer: false,
        state: "open",
        isDraft: false,
        baseBranch: "main",
        headBranch: "feature/thing",
        isBehindBase: false,
        hasConflicts: false,
        reviewDecision: "reviewRequired",
        reviews: [],
        requestedReviewers: [],
        checks: [check("passed")],
        conversation: [],
        labels: [],
        ...changes,
    }
}

describe("worstCheckState", () => {
    it("puts a failure before a running check, and both before a pass", () => {
        expect(worstCheckState([check("passed"), check("pending"), check("failed")])).toBe("failed")
        expect(worstCheckState([check("passed"), check("pending")])).toBe("pending")
        expect(worstCheckState([check("skipped"), check("passed")])).toBe("passed")
    })

    it("is null without checks", () => {
        expect(worstCheckState([])).toBeNull()
    })
})

describe("isApproved", () => {
    it("takes GitHub's verdict, or the reader's own approval where no review is required", () => {
        expect(isApproved(pullRequest({ reviewDecision: "approved" }))).toBe(true)
        expect(isApproved(pullRequest({ reviewDecision: null, isApprovedByViewer: true }))).toBe(true)
        expect(isApproved(pullRequest())).toBe(false)
    })
})
