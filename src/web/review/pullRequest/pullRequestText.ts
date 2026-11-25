import {
    CHECK_STATES_BY_WEIGHT,
    countChecks,
    type CheckState,
    type PullRequestCheck,
    type PullRequestOverview,
} from "../../../shared/pullRequest"
import type { StackPullRequest } from "../../../shared/stack"

/** Where a pull request stands on GitHub, as the one word its chip shows. */
export type PullRequestStanding = "draft" | "open" | "merged" | "closed"

export function standingOf(overview: PullRequestOverview): PullRequestStanding {
    return overview.state === "open" && overview.isDraft ? "draft" : overview.state
}

export const STANDING_LABELS: Record<PullRequestStanding, string> = {
    draft: "Draft",
    open: "Open",
    merged: "Merged",
    closed: "Closed",
}

const CHECK_STATE_WORDS: Record<CheckState, string> = {
    failed: "failed",
    pending: "running",
    passed: "passed",
    skipped: "skipped",
}

/** Every state the checks are in with its count, the one that matters most first: "1 failed, 12 passed". */
export function describeChecks(checks: readonly PullRequestCheck[]): string {
    const totals = countChecks(checks)
    const parts = CHECK_STATES_BY_WEIGHT.filter((state) => totals[state] > 0).map(
        (state) => `${totals[state]} ${CHECK_STATE_WORDS[state]}`,
    )

    return parts.length > 0 ? parts.join(", ") : "No checks"
}

/** GitHub's verdict over the reviews in a few words, or null when the repository asks for no review. */
export function describeReviewDecision(overview: PullRequestOverview): string | null {
    switch (overview.reviewDecision) {
        case "approved":
            return "Approved"
        case "changesRequested":
            return "Changes requested"
        case "reviewRequired":
            return "Review required"
        default:
            return overview.isApprovedByViewer ? "Approved" : null
    }
}

/**
 * A pull request of a stack in a few words: what stands out about it on GitHub, then how far the reader's review
 * of it is. Checks that passed go unsaid. `progress` is the review's own count, which for the pull request on
 * screen is newer than what came with the stack.
 */
export function describeStackEntry(
    pullRequest: StackPullRequest,
    isHere: boolean,
    progress: { reviewed: number; total: number } | null = pullRequest.review,
): string {
    const isYetToLand = pullRequest.state === "open" || pullRequest.state === "draft"
    const parts: (string | null)[] = [isHere ? "this one" : null]

    if (isYetToLand) {
        parts.push(
            pullRequest.state === "draft" ? "Draft" : null,
            pullRequest.hasChangesRequested ? "Changes requested" : pullRequest.isApproved ? "Approved" : null,
            pullRequest.hasConflicts ? "Conflicts" : null,
            pullRequest.checks === "failed" ? "Checks failed" : null,
            pullRequest.checks === "pending" ? "Checks running" : null,
        )
    } else {
        parts.push(pullRequest.state === "merged" ? "Landed" : "Closed")
    }

    // A review with no files is one whose commits can't be told from its base any more. It has nothing to say.
    if (progress && progress.total > 0) {
        parts.push(`${progress.reviewed} of ${progress.total} reviewed`)
    } else if (isYetToLand && !isHere) {
        parts.push("not opened yet")
    }

    return parts.filter((part) => part !== null).join(" · ")
}
