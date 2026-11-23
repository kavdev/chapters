import {
    isApproved,
    worstCheckState,
    type CheckState,
    type PullRequestOverview,
    type PullRequestReview,
} from "../../../shared/pullRequest"
import type { ReviewProjects } from "../../../shared/project"
import type { Progress } from "../../../shared/reviewState"
import type { ReviewTicket } from "../../../shared/ticket"
import { StateIcon } from "../StateIcon"

import { CheckList } from "./CheckList"
import { CheckStateIcon } from "./CheckStateIcon"
import { ProjectRow } from "./ProjectRow"
import styles from "./PullRequestPage.module.css"
import { describeReviewDecision } from "./pullRequestText"
import { ReadinessRow } from "./ReadinessRow"
import { TicketsRow } from "./TicketsRow"

const REVIEW_VERBS: Record<PullRequestReview["state"], string | null> = {
    approved: "approved",
    changesRequested: "requested changes",
    commented: "commented",
    dismissed: null,
    pending: null,
}

/** GitHub's verdict, then what each reviewer did and who has yet to: "Review required · sam commented". */
function describeReviews(overview: PullRequestOverview): string {
    const parts = [describeReviewDecision(overview) ?? "No review required"]
    for (const review of overview.reviews) {
        const verb = REVIEW_VERBS[review.state]
        if (verb) {
            parts.push(`${review.author} ${verb}`)
        }
    }
    if (overview.requestedReviewers.length > 0) {
        parts.push(`waiting on ${overview.requestedReviewers.join(", ")}`)
    }

    return parts.join(" · ")
}

function reviewsState(overview: PullRequestOverview): CheckState {
    if (overview.reviewDecision === "changesRequested") {
        return "failed"
    }
    if (isApproved(overview)) {
        return "passed"
    }

    return overview.reviewDecision === "reviewRequired" ? "pending" : "skipped"
}

/** What decides whether a pull request can go in: your review, the checks, the reviews and the base. */
export function Readiness(props: {
    overview: PullRequestOverview
    progress: Progress
    tickets: readonly ReviewTicket[]
    projects: ReviewProjects | undefined
    onShowProject: (() => void) | undefined
    isCheckListOpen: boolean
    onSetCheckListOpen: (isOpen: boolean) => void
}) {
    const { overview, progress } = props
    const changedNote = progress.changed > 0 ? `, ${progress.changed} changed since you reviewed` : ""

    return (
        <dl className={styles.rows}>
            <ReadinessRow label="Files" icon={<StateIcon progress={progress} />}>
                {progress.reviewed} of {progress.total} reviewed{changedNote}
            </ReadinessRow>
            <ReadinessRow
                label="Checks"
                icon={<CheckStateIcon state={worstCheckState(overview.checks) ?? "skipped"} label="Checks" />}
            >
                {overview.checks.length === 0 ? (
                    "No checks"
                ) : (
                    <CheckList
                        checks={overview.checks}
                        isOpen={props.isCheckListOpen}
                        onSetOpen={props.onSetCheckListOpen}
                    />
                )}
            </ReadinessRow>
            <ReadinessRow label="Reviews" icon={<CheckStateIcon state={reviewsState(overview)} label="Reviews" />}>
                {describeReviews(overview)}
            </ReadinessRow>
            {overview.state === "open" && <BaseRow overview={overview} />}
            {props.tickets.length > 0 && <TicketsRow tickets={props.tickets} />}
            {props.projects && props.onShowProject && props.projects.projects.length > 0 && (
                <ProjectRow projects={props.projects} onShowProject={props.onShowProject} />
            )}
        </dl>
    )
}

/** Where the branch stands against its base. */
function BaseRow(props: { overview: PullRequestOverview }) {
    const { overview } = props
    const base = <code>{overview.baseBranch}</code>

    if (overview.hasConflicts) {
        return (
            <ReadinessRow label="Base" icon={<CheckStateIcon state="failed" label="Conflicts" />}>
                Conflicts with {base}
            </ReadinessRow>
        )
    }
    if (overview.isBehindBase) {
        return (
            <ReadinessRow label="Base" icon={<CheckStateIcon state="pending" label="Behind" />}>
                Behind {base}
            </ReadinessRow>
        )
    }

    return (
        <ReadinessRow label="Base" icon={<CheckStateIcon state="passed" label="Up to date" />}>
            Up to date with {base}
        </ReadinessRow>
    )
}
