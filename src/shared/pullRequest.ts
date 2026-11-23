import type { CheckState, PullRequestCheck, PullRequestOverview } from "./pullRequest.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type {
    CheckState,
    ConversationEntry,
    PullRequestCheck,
    PullRequestOverview,
    PullRequestReview,
} from "./pullRequest.schema"

type CheckTotals = Record<CheckState, number>

/** The states of checks, the one that matters most first. */
export const CHECK_STATES_BY_WEIGHT: readonly CheckState[] = ["failed", "pending", "passed", "skipped"]

export function countChecks(checks: readonly PullRequestCheck[]): CheckTotals {
    const totals: CheckTotals = { passed: 0, failed: 0, pending: 0, skipped: 0 }
    for (const check of checks) {
        totals[check.state] += 1
    }

    return totals
}

/** The state that says the most about a set of checks: the first of failed, running, passed and skipped. */
export function worstCheckState(checks: readonly PullRequestCheck[]): CheckState | null {
    const totals = countChecks(checks)

    return CHECK_STATES_BY_WEIGHT.find((state) => totals[state] > 0) ?? null
}

/** Whether a pull request has the approval it needs, by GitHub's verdict or by the signed-in user's own. */
export function isApproved(overview: PullRequestOverview): boolean {
    return overview.reviewDecision === "approved" || overview.isApprovedByViewer
}
