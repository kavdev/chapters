import { describe, expect, it } from "vitest"

import type { CommitSummary, ReadyReviewSnapshot } from "../../shared/review"
import { DEFAULT_VIEW_STATE } from "../../shared/review.schema"
import { buildMarkIndex } from "../../shared/reviewState"

import { initialPinnedCommit, isCurrent, pinCommit, successorOf } from "./pinnedCommit"

function commit(sha: string, subject: string): CommitSummary {
    return {
        sha,
        parentRevision: "parent",
        subject,
        body: "",
        authorName: "Someone",
        authoredAt: "2026-11-22T00:00:00Z",
        isMerge: false,
        files: [
            {
                path: `${subject}.ts`,
                previousPath: null,
                status: "added",
                additions: 1,
                deletions: 0,
                isBinary: false,
                diffKey: `key-${subject}`,
            },
        ],
        changeKey: `change-${subject}`,
    }
}

function snapshot(commits: CommitSummary[]): ReadyReviewSnapshot {
    return {
        status: "ready",
        review: {
            id: "review",
            title: "A review",
            kind: "range",
            repositoryPath: "/repo",
            baseRef: "main",
            headRef: "feature",
            pullRequestNumber: null,
            pullRequestUrl: null,
            openedAt: "2026-11-22T00:00:00Z",
        },
        baseSha: "base",
        headSha: commits.at(-1)?.sha ?? "base",
        mergeBaseSha: "base",
        commits,
        fingerprint: commits.map((entry) => entry.sha).join(""),
        unpushed: null,
    }
}

const NO_MARKS = buildMarkIndex([])

describe("a pinned commit after the branch changes", () => {
    const before = snapshot([commit("a1", "First"), commit("b1", "Second"), commit("c1", "Third")])
    const pinned = pinCommit(before, "b1")

    it("is current while its SHA is still in the review", () => {
        expect(pinned && isCurrent(pinned, before)).toBe(true)
    })

    it("is followed by subject when a rebase gives it a new SHA", () => {
        const rebased = snapshot([commit("a2", "First"), commit("b2", "Second"), commit("c2", "Third")])

        expect(pinned && isCurrent(pinned, rebased)).toBe(false)
        expect(pinned && successorOf(pinned, rebased)?.commit.sha).toBe("b2")
    })

    it("falls back to the commit now at its position when it was reworded", () => {
        const reworded = snapshot([commit("a2", "First"), commit("b2", "Second, reworded"), commit("c2", "Third")])

        expect(pinned && successorOf(pinned, reworded)?.commit.sha).toBe("b2")
    })

    it("falls back to the last commit when the review got shorter", () => {
        const shorter = snapshot([commit("a2", "Only")])

        expect(pinned && successorOf(pinned, shorter)?.commit.sha).toBe("a2")
    })

    it("has no successor in a review with no commits", () => {
        expect(pinned && successorOf(pinned, snapshot([]))).toBeNull()
    })
})

describe("where a review opens", () => {
    const review = snapshot([commit("a1", "First"), commit("b1", "Second")])

    it("opens on the commit it was left on, found by subject after a rebase", () => {
        const viewState = { ...DEFAULT_VIEW_STATE, selection: { sha: "gone", subject: "Second" } }

        expect(initialPinnedCommit(review, viewState, NO_MARKS)?.commit.sha).toBe("b1")
    })

    it("opens a new review on the first commit that has something left to review", () => {
        const firstReviewed = buildMarkIndex([
            { path: "First.ts", diffKey: "key-First", commitSubject: "First", commitSha: "a1" },
        ])

        expect(initialPinnedCommit(review, DEFAULT_VIEW_STATE, firstReviewed)?.commit.sha).toBe("b1")
    })

    it("opens on nothing when there are no commits", () => {
        expect(initialPinnedCommit(snapshot([]), DEFAULT_VIEW_STATE, NO_MARKS)).toBeNull()
    })
})
