import { describe, expect, it } from "vitest"

import {
    isApproved,
    isGitHubAttachment,
    loomRecordingOf,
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

describe("isGitHubAttachment", () => {
    it("knows the two addresses GitHub gives an attachment", () => {
        expect(
            isGitHubAttachment("https://github.com/user-attachments/assets/11111111-2222-4333-8444-555555555555"),
        ).toBe(true)
        expect(isGitHubAttachment("https://github.com/owner/name/assets/1234567/11111111-2222-4333-8444")).toBe(true)
    })

    it("takes nothing else, on GitHub or off it", () => {
        expect(isGitHubAttachment("https://github.com/owner/name/pull/12")).toBe(false)
        expect(isGitHubAttachment("https://github.com/user-attachments/assets/11111111/../../settings")).toBe(false)
        expect(isGitHubAttachment("https://example.com/user-attachments/assets/11111111-2222")).toBe(false)
        expect(isGitHubAttachment("http://github.com/user-attachments/assets/11111111-2222")).toBe(false)
    })
})

describe("loomRecordingOf", () => {
    it("reads the recording from a share link", () => {
        expect(loomRecordingOf("https://www.loom.com/share/0123456789abcdef0123456789abcdef")).toBe(
            "0123456789abcdef0123456789abcdef",
        )
        expect(loomRecordingOf("https://www.loom.com/share/0123456789abcdef0123456789abcdef?sid=1")).toBe(
            "0123456789abcdef0123456789abcdef",
        )
    })

    it("is null for other Loom pages and other sites", () => {
        expect(loomRecordingOf("https://www.loom.com/looms/folders/Feature-Demos-88300e33")).toBeNull()
        expect(loomRecordingOf("https://example.com/share/0123456789abcdef0123456789abcdef")).toBeNull()
    })
})
