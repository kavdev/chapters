// What the overview shows of the pull requests this one is tied to: those it depends on, and the GitHub stack it
// is part of.

import { useState } from "react"

import type { CheckState } from "../../../shared/pullRequest"
import type { Progress } from "../../../shared/reviewState"
import {
    layersOf,
    placeIn,
    standingOf,
    type PullRequestStack,
    type Standing,
    type StackPullRequest,
} from "../../../shared/stack"
import { Keys } from "../../Keys"

import { CheckStateIcon } from "./CheckStateIcon"
import styles from "./PullRequestPage.module.css"
import { describeStackEntry } from "./pullRequestText"
import { ReadinessRow } from "./ReadinessRow"
import { stackLink } from "./stackLink"
import { StackMark } from "./StackMark"

const STANDING_MARKS: Record<Standing, CheckState> = {
    landed: "passed",
    ready: "passed",
    waiting: "pending",
    trouble: "failed",
}

const STANDING_WORDS: Record<Standing, string> = {
    landed: "Landed",
    ready: "Ready to land",
    waiting: "Waiting on a review or a check",
    trouble: "Something to fix first",
}

/**
 * A pull request this one waits on with no GitHub stack between them, drawn as a stack draws its entries: where
 * it stands, and how far the reader's review of it is. It opens that pull request's review.
 */
export function DependencyEntry(props: { pullRequest: StackPullRequest; reviewId: string; title: string }) {
    const { pullRequest } = props
    const standing = standingOf(pullRequest)

    return (
        <a
            className={`${styles.stackEntry} ${styles.dependency}`}
            href={stackLink(pullRequest, props.reviewId)}
            title={props.title}
        >
            <CheckStateIcon state={STANDING_MARKS[standing]} label={STANDING_WORDS[standing]} />
            <span className={styles.stackNumber}>#{pullRequest.number}</span>
            <span className={styles.stackTitle}>{pullRequest.title}</span>
            <span className={styles.stackState}>{describeStackEntry(pullRequest, false, pullRequest.review)}</span>
        </a>
    )
}

/** The mark of the row of pull requests this one depends on: the worst of where they stand. */
function dependenciesState(pullRequests: readonly StackPullRequest[]): CheckState {
    const standings = pullRequests.map(standingOf)
    if (standings.includes("trouble")) {
        return "failed"
    }

    return standings.includes("waiting") ? "pending" : "passed"
}

/**
 * The pull requests the description says this one depends on, in a "Depends on #12" line, that have yet to
 * land. The row is there whenever the description names one, in a GitHub stack or out of one, and also when
 * the pull request named is the one whose branch this is built on, which is under the Base line as well.
 */
export function DependsOnRow(props: { pullRequests: readonly StackPullRequest[]; reviewId: string }) {
    return (
        <ReadinessRow
            label="Depends on"
            icon={<CheckStateIcon state={dependenciesState(props.pullRequests)} label="Depends on" />}
        >
            <div className={styles.dependencies}>
                {props.pullRequests.map((pullRequest) => (
                    <DependencyEntry
                        key={pullRequest.number}
                        pullRequest={pullRequest}
                        reviewId={props.reviewId}
                        title={`The description says this pull request depends on #${pullRequest.number}.`}
                    />
                ))}
            </div>
        </ReadinessRow>
    )
}

/** How many pull requests on each side of this one a long stack shows before it is asked for all of them. */
const STACK_NEIGHBOURS_SHOWN = 2

/**
 * The GitHub stack the pull request is part of, drawn as a stack is: the pull request that lands last on top,
 * the one on the base branch at the bottom. Each line says where that pull request stands and how far your
 * review of it is, and opens it in Chapters, in this tab. Shift with the up and down arrows does the same for
 * the neighbours.
 */
export function StackRow(props: { stack: PullRequestStack; number: number; progress: Progress; reviewId: string }) {
    const { stack } = props
    const [showsAll, setShowsAll] = useState(false)
    const layers = layersOf(stack, props.number)
    const place = placeIn(stack, props.number)
    if (!layers || !place) {
        return null
    }

    const size = stack.pullRequests.length
    const fromTheTop = stack.pullRequests.map((pullRequest, index) => ({ pullRequest, position: index + 1 })).reverse()
    const shown = showsAll
        ? fromTheTop
        : fromTheTop.filter((entry) => Math.abs(entry.position - place.position) <= STACK_NEIGHBOURS_SHOWN)
    const hiddenAbove = showsAll ? 0 : Math.max(0, size - place.position - STACK_NEIGHBOURS_SHOWN)
    const hiddenBelow = showsAll ? 0 : Math.max(0, place.position - 1 - STACK_NEIGHBOURS_SHOWN)
    const showAll = (count: number, side: string) => (
        <li>
            <button type="button" className={styles.stackMore} onClick={() => setShowsAll(true)}>
                {count} more {side}
            </button>
        </li>
    )

    return (
        <ReadinessRow label="Stack" icon={<StackMark layers={layers} />}>
            <span className={styles.stackSummary}>
                <span>
                    {place.position} of {size}, on <code>{stack.baseBranch}</code>
                </span>
                <span className={styles.stackKeys}>
                    <Keys>⇧↑</Keys> above <Keys>⇧↓</Keys> below
                </span>
            </span>
            <ol className={styles.stack} reversed>
                {hiddenAbove > 0 && showAll(hiddenAbove, "above")}
                {shown.map(({ pullRequest }) => {
                    const isHere = pullRequest.number === props.number
                    const standing = standingOf(pullRequest)
                    const content = (
                        <>
                            <CheckStateIcon state={STANDING_MARKS[standing]} label={STANDING_WORDS[standing]} />
                            <span className={styles.stackNumber}>#{pullRequest.number}</span>
                            <span className={styles.stackTitle} title={pullRequest.title}>
                                {pullRequest.title}
                            </span>
                            <span className={styles.stackState}>
                                {describeStackEntry(pullRequest, isHere, isHere ? props.progress : pullRequest.review)}
                            </span>
                        </>
                    )

                    return (
                        <li key={pullRequest.number}>
                            {isHere ? (
                                <span className={`${styles.stackEntry} ${styles.stackHere}`} aria-current="true">
                                    {content}
                                </span>
                            ) : (
                                <a className={styles.stackEntry} href={stackLink(pullRequest, props.reviewId)}>
                                    {content}
                                </a>
                            )}
                        </li>
                    )
                })}
                {hiddenBelow > 0 && showAll(hiddenBelow, "below")}
            </ol>
        </ReadinessRow>
    )
}

/** On a pull request that has landed: the way on to the next one up its stack that has yet to. */
export function NextInStack(props: { pullRequest: StackPullRequest; reviewId: string }) {
    const { pullRequest } = props

    return (
        <div className={styles.actions}>
            <a
                className={styles.primary}
                href={stackLink(pullRequest, props.reviewId)}
                title={`The next pull request up the stack: ${pullRequest.title}`}
            >
                Open #{pullRequest.number}
            </a>
        </div>
    )
}
