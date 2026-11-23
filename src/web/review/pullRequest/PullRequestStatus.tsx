import { countChecks, worstCheckState, type PullRequestOverview } from "../../../shared/pullRequest"

import { Skeleton } from "../../Skeleton"

import { CheckStateIcon } from "./CheckStateIcon"
import styles from "./PullRequestStatus.module.css"
import {
    describeChecks,
    describeReviewDecision,
    STANDING_LABELS,
    standingOf,
    type PullRequestStanding,
} from "./pullRequestText"

const STANDING_STYLES: Record<PullRequestStanding, string | undefined> = {
    draft: styles.isDraft,
    open: styles.isOpen,
    merged: styles.isMerged,
    closed: styles.isClosed,
}

/** Where a pull request stands on GitHub, as a small pill: Draft, Open, Merged or Closed. */
export function StandingChip(props: { overview: PullRequestOverview }) {
    const standing = standingOf(props.overview)

    return <span className={`${styles.standing} ${STANDING_STYLES[standing]}`}>{STANDING_LABELS[standing]}</span>
}

type PullRequestStatusProps = {
    /** The pull request as GitHub has it, or undefined until it has been read. */
    overview: PullRequestOverview | undefined
    /** Why GitHub could not be read, when it couldn't. */
    error: string | null
    /** Whether the overview is what the page is showing. */
    isOpen: boolean
    onOpen: () => void
}

/**
 * The pull request's line in the rail's header: where it stands, its checks, its reviews and whether it is behind
 * its base, each in a word or two. The whole line is a button that opens the overview.
 */
export function PullRequestStatus(props: PullRequestStatusProps) {
    const { overview } = props

    return (
        <button
            type="button"
            className={`${styles.status} ${props.isOpen ? styles.current : ""}`}
            aria-current={props.isOpen}
            title="Open the pull request overview (O)"
            onClick={props.onOpen}
        >
            <span className={styles.facts}>
                {overview ? (
                    <Facts overview={overview} />
                ) : props.error ? (
                    <span className={styles.problem}>GitHub could not be read</span>
                ) : (
                    // The shapes of the facts to come: a pill and two of the facts.
                    <span aria-label="Reading the pull request from GitHub">
                        <Skeleton width={44} height={16} />
                        <Skeleton width={64} />
                        <Skeleton width={84} />
                    </span>
                )}
            </span>
            <kbd>O</kbd>
        </button>
    )
}

function Facts(props: { overview: PullRequestOverview }) {
    const { overview } = props
    const worstCheck = worstCheckState(overview.checks)
    const totals = countChecks(overview.checks)
    const reviewDecision = describeReviewDecision(overview)

    return (
        <>
            <StandingChip overview={overview} />
            {worstCheck && (
                <span className={styles.fact} title={`Checks: ${describeChecks(overview.checks)}`}>
                    <CheckStateIcon state={worstCheck} /> {totals[worstCheck]}{" "}
                    {worstCheck === "pending" ? "running" : worstCheck}
                </span>
            )}
            {reviewDecision && (
                <span className={`${styles.fact} ${overview.reviewDecision === "changesRequested" ? styles.bad : ""}`}>
                    {reviewDecision}
                </span>
            )}
            {overview.state === "open" && overview.hasConflicts && (
                <span className={`${styles.fact} ${styles.bad}`}>Conflicts</span>
            )}
            {overview.state === "open" && overview.isBehindBase && !overview.hasConflicts && (
                <span className={`${styles.fact} ${styles.behind}`}>Behind {overview.baseBranch}</span>
            )}
        </>
    )
}
