import type { ReactNode } from "react"

import {
    isApproved,
    worstCheckState,
    type CheckState,
    type PullRequestOverview,
    type PullRequestReview,
} from "../../../shared/pullRequest"
import type { ReviewProjects } from "../../../shared/project"
import type { Progress } from "../../../shared/reviewState"
import type { Dependency, PullRequestStack, StackPullRequest } from "../../../shared/stack"
import type { ReviewThread } from "../../../shared/reviewThread"
import type { ReviewTicket } from "../../../shared/ticket"
import { StateIcon } from "../StateIcon"

import { CheckList } from "./CheckList"
import { CheckStateIcon } from "./CheckStateIcon"
import { ProjectRow } from "./ProjectRow"
import styles from "./PullRequestPage.module.css"
import { describeReviewDecision } from "./pullRequestText"
import { ReadinessRow } from "./ReadinessRow"
import { stackLink } from "./stackLink"
import { DependencyEntry, DependsOnRow, StackRow } from "./StackRows"
import { ThreadsRow } from "./ThreadsRow"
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

/**
 * What decides whether a pull request can go in: your review, the checks, the reviews, the base and, for one in
 * a GitHub stack, the pull requests under it.
 */
export function Readiness(props: {
    overview: PullRequestOverview
    progress: Progress
    tickets: readonly ReviewTicket[]
    projects: ReviewProjects | undefined
    onShowProject: (() => void) | undefined
    stack: PullRequestStack | null
    dependencies: readonly Dependency[]
    threads: readonly ReviewThread[]
    chapterNumbers: ReadonlyMap<string, number>
    onShowThread: (thread: ReviewThread) => void
    reviewId: string
    isCheckListOpen: boolean
    onSetCheckListOpen: (isOpen: boolean) => void
    /** The workflows that labels start, each with a button that runs it, for the foot of the list of checks. */
    workflowRuns: ReactNode
    /** Whether the repository has such workflows, which opens the list on a pull request with no checks too. */
    hasWorkflowRuns: boolean
    onWantWorkflowRuns: () => void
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
                {overview.checks.length === 0 && !props.hasWorkflowRuns ? (
                    "No checks"
                ) : (
                    <CheckList
                        checks={overview.checks}
                        isOpen={props.isCheckListOpen}
                        onSetOpen={props.onSetCheckListOpen}
                        onWant={props.onWantWorkflowRuns}
                    >
                        {props.workflowRuns}
                    </CheckList>
                )}
            </ReadinessRow>
            <ReadinessRow label="Reviews" icon={<CheckStateIcon state={reviewsState(overview)} label="Reviews" />}>
                {describeReviews(overview)}
            </ReadinessRow>
            {overview.state === "open" && (
                <BaseRow
                    overview={overview}
                    stack={props.stack}
                    builtOn={
                        // In a stack the Base line already names the pull request below.
                        props.stack ? null : (props.dependencies.find((each) => each.isBase)?.pullRequest ?? null)
                    }
                    reviewId={props.reviewId}
                />
            )}
            {overview.state === "open" && props.dependencies.some((each) => each.isNamed) && (
                <DependsOnRow
                    pullRequests={props.dependencies.filter((each) => each.isNamed).map((each) => each.pullRequest)}
                    reviewId={props.reviewId}
                />
            )}
            {props.stack && (
                <StackRow stack={props.stack} number={overview.number} progress={progress} reviewId={props.reviewId} />
            )}
            {props.threads.length > 0 && (
                <ThreadsRow
                    threads={props.threads}
                    chapterNumbers={props.chapterNumbers}
                    onShowThread={props.onShowThread}
                />
            )}
            {props.tickets.length > 0 && <TicketsRow tickets={props.tickets} />}
            {props.projects && props.onShowProject && props.projects.projects.length > 0 && (
                <ProjectRow projects={props.projects} onShowProject={props.onShowProject} />
            )}
        </dl>
    )
}

/**
 * Where the branch stands against its base. In a GitHub stack the base is named as the pull request below.
 *
 * A pull request can also be built on another one's branch with no stack between them. The base is then still
 * named as the branch it is, and the pull request that branch belongs to is shown under it.
 */
function BaseRow(props: {
    overview: PullRequestOverview
    stack: PullRequestStack | null
    builtOn: StackPullRequest | null
    reviewId: string
}) {
    const { overview, builtOn } = props
    const builtOnEntry = builtOn && (
        <DependencyEntry
            pullRequest={builtOn}
            reviewId={props.reviewId}
            title={`This pull request is built on #${builtOn.number}'s branch. They are not a GitHub stack.`}
        />
    )
    const below = props.stack?.pullRequests.find((pullRequest) => pullRequest.headBranch === overview.baseBranch)
    const base = below ? (
        <>
            <a className={styles.inlineLink} href={stackLink(below, props.reviewId)} title={below.title}>
                #{below.number}
            </a>
            , the pull request below it
        </>
    ) : (
        <code>{overview.baseBranch}</code>
    )

    if (overview.hasConflicts) {
        return (
            <ReadinessRow label="Base" icon={<CheckStateIcon state="failed" label="Conflicts" />}>
                Conflicts with {base}
                {builtOnEntry}
            </ReadinessRow>
        )
    }
    if (overview.isBehindBase) {
        return (
            <ReadinessRow label="Base" icon={<CheckStateIcon state="pending" label="Behind" />}>
                Behind {base}
                {builtOnEntry}
            </ReadinessRow>
        )
    }

    return (
        <ReadinessRow label="Base" icon={<CheckStateIcon state="passed" label="Up to date" />}>
            Up to date with {base}
            {builtOnEntry}
        </ReadinessRow>
    )
}
