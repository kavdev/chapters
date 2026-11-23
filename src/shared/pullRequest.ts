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

/**
 * Whether the checks stand in the way of approving. A failed or still-running check does. Skipped checks don't,
 * and neither does having none: a draft's checks are skipped, and some repositories run none.
 */
export function areChecksGreen(checks: readonly PullRequestCheck[]): boolean {
    const totals = countChecks(checks)

    return totals.failed === 0 && totals.pending === 0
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

/** What still stands between a pull request and approving it, as sentences for the reader. Empty when ready. */
export function approvalBlockers(overview: PullRequestOverview, reviewedFiles: number, totalFiles: number): string[] {
    const totals = countChecks(overview.checks)
    const blockers: string[] = []

    if (reviewedFiles < totalFiles) {
        const left = totalFiles - reviewedFiles
        blockers.push(`${left} ${left === 1 ? "file is" : "files are"} not reviewed yet.`)
    }
    if (totals.failed > 0) {
        blockers.push(`${totals.failed} ${totals.failed === 1 ? "check has" : "checks have"} failed.`)
    }
    if (totals.pending > 0) {
        blockers.push(`${totals.pending} ${totals.pending === 1 ? "check is" : "checks are"} still running.`)
    }

    return blockers
}

/** Where the Chapters server hands out an attachment it loaded from GitHub. The address goes in `?url=`. */
export const GITHUB_ATTACHMENT_PATH = "/github-attachment"

/** The id of a Loom recording, from the link Loom gives to share it. Null for any other address. */
export function loomRecordingOf(url: string): string | null {
    return /^https:\/\/(?:www\.)?loom\.com\/share\/([0-9a-f]{16,})(?:[?#].*)?$/.exec(url)?.[1] ?? null
}

/** An image or file attached to an issue or a pull request: the address GitHub gives it when it is dropped in. */
const ATTACHMENT_PATTERN =
    /^https:\/\/github\.com\/(?:user-attachments\/assets\/[0-9a-f-]{8,}|[\w.-]+\/[\w.-]+\/assets\/\d+\/[0-9a-f-]{8,})$/

/**
 * Whether an address is an attachment on GitHub. In a private repository GitHub gives these to a signed-in user
 * only, so the page asks the Chapters server for them.
 */
export function isGitHubAttachment(url: string): boolean {
    return ATTACHMENT_PATTERN.test(url)
}
