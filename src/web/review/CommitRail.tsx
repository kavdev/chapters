import { Fragment, useEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from "react"

import { isWaitingToBeSent, type Note } from "../../shared/note"
import type { PullRequestOverview } from "../../shared/pullRequest"
import type { CalloutLevel, CommitSummary, FileChange, GuideState, ReadyReviewSnapshot } from "../../shared/review"
import {
    commitProgress,
    fileReviewState,
    reviewProgress,
    type FileReviewState,
    type MarkIndex,
    type Progress,
} from "../../shared/reviewState"
import type { Ticket } from "../../shared/ticket"
import { shortRef } from "../format"
import type { ReviewThread } from "../../shared/reviewThread"
import { Chevron } from "../Chevron"
import { SparkIcon } from "../icons"
import { Keys } from "../Keys"
import { PathText } from "../PathText"

import styles from "./CommitRail.module.css"
import { groupFiles } from "./guides/fileGroups"
import { splitPath } from "./fileRules"
import type { PinnedCommit } from "./pinnedCommit"
import { PullRequestStatus } from "./pullRequest/PullRequestStatus"
import { StateIcon } from "./StateIcon"
import { TicketDot } from "./tickets/TicketChip"
import { runsByTicket, splitAtTickets, ticketsOfCommit } from "./tickets/tickets"

type CommitRailProps = {
    snapshot: ReadyReviewSnapshot
    markIndex: MarkIndex
    pinned: PinnedCommit
    /** False when the pinned change is no longer in the snapshot, so no row here stands for it. */
    isPinnedCurrent: boolean
    /** The guide state of each commit that has one, by change key. */
    guideStates: Record<string, GuideState>
    groupByGuide: boolean
    /** Whether neighbouring chapters about the same Linear ticket are put under one heading. */
    groupByTicket: boolean
    /** Rows whose file list was opened or closed by hand. A row not listed shows its files while it is open. */
    expansion: Record<string, boolean>
    /** The Linear tickets the review's commits name, with where each stands. */
    tickets: readonly Ticket[]
    /** The reader's notes on the review's commits. */
    notes: readonly Note[]
    /** The pull request's review threads on GitHub, each with the chapter it belongs in. */
    threads: readonly ReviewThread[]
    /** Opens the dialog that sends notes to an agent. */
    onSendNotes: () => void
    /** Opens the view of the tickets' Linear project. Missing when the review's tickets are in no project. */
    onShowProject: (() => void) | undefined
    /** The review's pull request as GitHub has it, or why it could not be read. Null for a review of local refs. */
    pullRequest: { overview: PullRequestOverview | undefined; error: string | null } | null
    /** Whether the pull request overview is on screen in place of a commit. */
    isOverviewOpen: boolean
    onOpenOverview: () => void
    onSetExpanded: (keys: string[], isExpanded: boolean) => void
    onPinCommit: (sha: string) => void
    /** Opens the dialog that writes guides for the review's commits. */
    onAskForGuides: () => void
    /** Opens the commit and brings the file into view. */
    onShowFile: (sha: string, path: string) => void
}

/**
 * The left column: every commit of the review, always visible, with its full subject and how much of it is
 * reviewed. Any commit's files can be listed under it, whether or not it is the open one, so the whole review
 * can be scanned for which commit touches what.
 */
export function CommitRail(props: CommitRailProps) {
    const { snapshot, markIndex, pinned, isPinnedCurrent, expansion } = props
    const { review } = snapshot
    const isCommitOpen = (commit: CommitSummary): boolean => isPinnedCurrent && pinned.commit.sha === commit.sha
    const isCommitExpanded = (commit: CommitSummary): boolean => expansion[commit.changeKey] ?? isCommitOpen(commit)

    // The open chapter is kept in sight. In a long review it is otherwise far out of the list after a key, a
    // reload or "Back to commit". Only a change of chapter does this, so scrolling the list by hand is left alone.
    const list = useRef<HTMLOListElement>(null)
    const openSha = isPinnedCurrent && !props.isOverviewOpen ? pinned.commit.sha : null
    const hasShownOpenRow = useRef(false)
    useEffect(() => {
        const row = list.current?.querySelector('[aria-current="true"]')
        // The first time it is put in the middle, and after that only moved as far as it takes to show it.
        row?.scrollIntoView({ block: hasShownOpenRow.current ? "nearest" : "center" })
        hasShownOpenRow.current ||= row !== null && row !== undefined
    }, [openSha])

    /**
     * The list is one stop in the Tab order: Tab lands on one chapter's row and the next Tab leaves the list, where
     * every arrow and row was a stop of its own before, two for each chapter. Inside, the arrows move: up and
     * down over the rows and the files under them, right shows a chapter's files and left hides them. Home and
     * End go to the first and last row.
     *
     * The arrows only do that once the keyboard has come into the list with Tab. After a click on a row they stay
     * what they are everywhere else on the page, the keys that move over the files of the open commit.
     */
    const [focusedSha, setFocusedSha] = useState<string | null>(null)
    const hasKeyboardInList = useRef(false)
    const tabStopSha =
        snapshot.commits.find((commit) => commit.sha === focusedSha)?.sha ?? openSha ?? snapshot.commits[0]?.sha

    function followFocus(event: FocusEvent<HTMLOListElement>): void {
        hasKeyboardInList.current = event.target.matches(":focus-visible")
        setFocusedSha(event.target.closest<HTMLElement>("li[data-sha]")?.dataset.sha ?? null)
    }

    function moveInList(event: KeyboardEvent<HTMLOListElement>): void {
        const focused = document.activeElement as HTMLElement | null
        const stops = [...event.currentTarget.querySelectorAll<HTMLElement>(`.${styles.rowMain}, .${styles.file}`)]
        const position = focused ? stops.indexOf(focused) : -1
        const hasModifier = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        if (!hasKeyboardInList.current || !focused || position < 0 || hasModifier) {
            return
        }

        const chapter = focused.closest<HTMLElement>("li[data-sha]")
        const commit = snapshot.commits.find((candidate) => candidate.sha === chapter?.dataset.sha)
        const isRow = focused.classList.contains(styles.rowMain ?? "")
        const moves: Record<string, number> = {
            ArrowDown: position + 1,
            ArrowUp: position - 1,
            Home: 0,
            End: stops.length - 1,
        }
        const destination = moves[event.key]
        if (destination !== undefined) {
            stops[destination]?.focus()
        } else if (event.key === "ArrowRight" && isRow && commit) {
            props.onSetExpanded([commit.changeKey], true)
        } else if (event.key === "ArrowLeft" && isRow && commit) {
            props.onSetExpanded([commit.changeKey], false)
        } else if (event.key === "ArrowLeft") {
            chapter?.querySelector<HTMLElement>(`.${styles.rowMain}`)?.focus()
        } else {
            return
        }

        // The page has keys of its own on the arrows, which are not meant while the list has them.
        event.preventDefault()
        event.stopPropagation()
    }

    const commitKeys = snapshot.commits.map((commit) => commit.changeKey)
    const areAllExpanded = snapshot.commits.length > 0 && snapshot.commits.every(isCommitExpanded)
    const unsentNotes = props.notes.filter(isWaitingToBeSent).length
    /** The number a pull request's review is titled with, such as `#6851`. Empty for any other review. */
    const pullRequestMark = /^#\d+(?= )/.exec(review.title)?.[0] ?? ""
    // The ticket each chapter is about: the first its message names. Chapters next to each other about the same
    // ticket share one line down the rail's edge, in the color of the ticket's state in Linear.
    const ticketOfChapter = snapshot.commits.map((commit) => ticketsOfCommit(commit, props.tickets)[0])

    /** The line at the left of chapter `number`: its color, and whether it runs on from the chapter above or below. */
    function stripeOf(number: number): { className?: string; style?: CSSProperties } {
        const ticket = ticketOfChapter[number - 1]
        if (!ticket) {
            return {}
        }

        const isSame = (other: Ticket | undefined): boolean => other?.identifier === ticket.identifier
        const joins = [
            isSame(ticketOfChapter[number - 2]) ? styles.joinsAbove : "",
            isSame(ticketOfChapter[number]) ? styles.joinsBelow : "",
        ]

        return {
            className: [styles.ofTicket, ...joins].join(" "),
            style: { "--ticket-color": ticket.stateColor } as CSSProperties,
        }
    }

    // Ungrouped, the chapters are one run with no heading.
    const runs = props.groupByTicket
        ? runsByTicket(snapshot.commits, props.tickets)
        : [{ ticket: null, chapters: snapshot.commits.map((commit, position) => ({ commit, number: position + 1 })) }]
    const hasEveryGuide = snapshot.commits.every((commit) => props.guideStates[commit.changeKey]?.status === "ready")

    return (
        <nav className={styles.rail} aria-label="Chapters">
            <header className={styles.header}>
                <h1 className={styles.title} title={review.title}>
                    {/* A pull request's number is said more quietly than its title, as the overview says it. */}
                    {pullRequestMark && <span className={styles.pullRequestNumber}>{pullRequestMark}</span>}
                    {/* Ticket ids in the title are said as quietly as they are in the rows below. */}
                    {splitAtTickets(review.title.slice(pullRequestMark.length), props.tickets).map(
                        (piece, position) =>
                            typeof piece === "string" ? (
                                <Fragment key={position}>{piece}</Fragment>
                            ) : (
                                <span key={position} className={styles.ticket}>
                                    {piece.identifier}
                                </span>
                            ),
                    )}
                </h1>
                <p className={styles.range}>
                    {shortRef(review.baseRef)} <span aria-label="from">←</span> {shortRef(review.headRef)}
                </p>
                {props.pullRequest && (
                    <PullRequestStatus
                        overview={props.pullRequest.overview}
                        error={props.pullRequest.error}
                        isOpen={props.isOverviewOpen}
                        onOpen={props.onOpenOverview}
                    />
                )}
                <ProgressBar progress={reviewProgress(markIndex, snapshot)} />
                <div className={styles.headerActions}>
                    <button type="button" onClick={() => props.onSetExpanded(commitKeys, !areAllExpanded)}>
                        {areAllExpanded ? "Hide all files" : "Show all files"} <Keys>⇧C</Keys>
                    </button>
                    <button type="button" onClick={props.onAskForGuides}>
                        <SparkIcon />
                        {hasEveryGuide ? "Rewrite guides" : "Write guides"} <kbd>G</kbd>
                    </button>
                    {props.onShowProject && (
                        <button type="button" onClick={props.onShowProject}>
                            Project <kbd>L</kbd>
                        </button>
                    )}
                    <button
                        type="button"
                        className={props.notes.length > 0 ? styles.wanted : styles.idle}
                        title={
                            props.notes.length === 0
                                ? "Your notes and questions on this review. There are none yet."
                                : `Your notes and questions on this review. ${unsentNotes === 0 ? "None waits" : unsentNotes === 1 ? "1 waits" : `${unsentNotes} wait`} to be sent.`
                        }
                        onClick={props.onSendNotes}
                    >
                        {props.notes.length > 0 ? `Notes (${props.notes.length})` : "Notes"} <kbd>T</kbd>
                    </button>
                </div>
            </header>

            <ol
                ref={list}
                className={styles.commits}
                onFocus={followFocus}
                onBlur={(event) => {
                    // Once the keyboard has left the list, Tab comes back to the open chapter.
                    if (!event.currentTarget.contains(event.relatedTarget)) {
                        setFocusedSha(null)
                    }
                }}
                onKeyDown={moveInList}
                style={{ "--number-width": `${String(snapshot.commits.length).length}ch` } as CSSProperties}
            >
                {runs.map((run) => (
                    <Fragment key={run.chapters[0]?.commit.sha}>
                        {props.groupByTicket && (
                            // A run about no ticket has no heading, only a line that sets it off from the last one.
                            <li className={run.ticket ? styles.ticketHeading : styles.ticketBreak}>
                                {run.ticket && (
                                    <>
                                        <TicketDot ticket={run.ticket} />
                                        <span className={styles.ticketId}>{run.ticket.identifier}</span>
                                        <span className={styles.ticketTitle} title={run.ticket.title}>
                                            {run.ticket.title}
                                        </span>
                                    </>
                                )}
                            </li>
                        )}
                        {run.chapters.map(({ commit, number }) => (
                            <li key={commit.sha} data-sha={commit.sha} {...stripeOf(number)}>
                                <CommitRow
                                    number={number}
                                    isTabStop={commit.sha === tabStopSha}
                                    subject={commit.subject}
                                    tickets={ticketsOfCommit(commit, props.tickets)}
                                    saidAbove={props.groupByTicket ? run.ticket : null}
                                    openThreads={
                                        props.threads.filter(
                                            (thread) =>
                                                !thread.isResolved && thread.place?.changeKey === commit.changeKey,
                                        ).length
                                    }
                                    unsentNotes={
                                        props.notes.filter(
                                            (note) =>
                                                note.commit.changeKey === commit.changeKey && isWaitingToBeSent(note),
                                        ).length
                                    }
                                    progress={commitProgress(markIndex, commit)}
                                    guideStatus={props.guideStates[commit.changeKey]?.status}
                                    isOpen={isCommitOpen(commit) && !props.isOverviewOpen}
                                    isExpanded={isCommitExpanded(commit)}
                                    onOpen={() => props.onPinCommit(commit.sha)}
                                    onToggleExpanded={() =>
                                        props.onSetExpanded([commit.changeKey], !isCommitExpanded(commit))
                                    }
                                />
                                {isCommitExpanded(commit) && (
                                    <FileList
                                        files={commit.files}
                                        guideState={props.guideStates[commit.changeKey]}
                                        groupByGuide={props.groupByGuide}
                                        stateOf={(file) => fileReviewState(markIndex, file, commit.subject)}
                                        onShow={(path) => props.onShowFile(commit.sha, path)}
                                    />
                                )}
                            </li>
                        ))}
                    </Fragment>
                ))}
            </ol>
        </nav>
    )
}

/** One commit in the rail: an arrow that shows or hides its files, and the row itself, which opens it. */
function CommitRow(props: {
    number: number
    subject: string
    /** The tickets the commit's message names. */
    tickets: readonly Ticket[]
    /** The ticket named in the heading above this chapter, which the row then doesn't repeat. */
    saidAbove: Ticket | null
    /** How many notes of the reader's on this commit are not sent yet. */
    unsentNotes: number
    /** How many of the pull request's GitHub threads in this chapter are not resolved. */
    openThreads: number
    progress: Progress
    /** Where the commit's guide stands, or undefined when it has none. */
    guideStatus: GuideState["status"] | undefined
    isOpen: boolean
    isExpanded: boolean
    /** True for the one row of the list that Tab lands on. The others are reached from it with the arrows. */
    isTabStop: boolean
    onOpen: () => void
    onToggleExpanded: () => void
}) {
    const { progress } = props
    // A chapter with every file reviewed and nothing of the reader's waiting in it steps back, so that in a long
    // review the chapters still to read stand out. The open one is left as it is.
    const isSettled =
        !props.isOpen &&
        progress.total > 0 &&
        progress.reviewed === progress.total &&
        props.unsentNotes === 0 &&
        props.openThreads === 0

    return (
        <div className={`${styles.row} ${props.isOpen ? styles.open : ""} ${isSettled ? styles.settled : ""}`}>
            <button
                type="button"
                className={styles.expander}
                tabIndex={-1}
                aria-expanded={props.isExpanded}
                aria-label={
                    props.isExpanded ? `Hide the files of ${props.subject}` : `Show the files of ${props.subject}`
                }
                onClick={props.onToggleExpanded}
            >
                <Chevron isOpen={props.isExpanded} inheritsColor />
            </button>
            <button
                type="button"
                className={styles.rowMain}
                tabIndex={props.isTabStop ? 0 : -1}
                aria-current={props.isOpen}
                onClick={props.onOpen}
            >
                <span className={styles.number}>{props.number}</span>
                <span className={styles.subject}>
                    <SubjectWithTickets
                        subject={props.subject}
                        tickets={props.tickets}
                        saidAbove={props.saidAbove}
                        leavesOutTickets={isSettled}
                    />
                    {progress.changed > 0 && (
                        <span className={styles.changedNote}>
                            {progress.changed} {progress.changed === 1 ? "file" : "files"} changed since you reviewed
                        </span>
                    )}
                </span>
                <span className={styles.count}>
                    {props.guideStatus === "ready" && (
                        <span className={styles.guideMark} title="This chapter has a guide">
                            <SparkIcon />
                        </span>
                    )}
                    {props.guideStatus === "running" && (
                        <span className={`${styles.guideMark} ${styles.writing}`} title="Its guide is being written">
                            <SparkIcon isMuted />
                        </span>
                    )}
                    <StateIcon progress={progress} /> {progress.reviewed}/{progress.total}
                    {props.unsentNotes > 0 && (
                        <span className={styles.notes} title="Notes of yours on this chapter that are not sent yet">
                            {props.unsentNotes} {props.unsentNotes === 1 ? "note" : "notes"}
                        </span>
                    )}
                    {props.openThreads > 0 && (
                        <span
                            className={`${styles.notes} ${styles.threads}`}
                            title="Review threads on GitHub in this chapter that are not resolved"
                        >
                            {props.openThreads} {props.openThreads === 1 ? "thread" : "threads"}
                        </span>
                    )}
                </span>
            </button>
        </div>
    )
}

/**
 * A commit's subject with each ticket id in it said more quietly than the words around it. A ticket the message
 * names only in its body is added after the subject, so no ticket goes unseen in the rail. Where a ticket
 * stands is not said here: it is the color of the line down the row's edge.
 */
function SubjectWithTickets(props: {
    subject: string
    tickets: readonly Ticket[]
    saidAbove: Ticket | null
    /** True for a settled chapter, whose ticket ids are all left out so that it reads as quietly as it looks. */
    leavesOutTickets: boolean
}) {
    const mark = (ticket: Ticket) => (
        <span className={styles.ticket} title={`${ticket.stateName}: ${ticket.title}`}>
            {ticket.identifier}
        </span>
    )
    // A ticket the heading above already names is left out of the row, with the space that led up to it.
    const isLeftOut = (piece: string | Ticket): boolean =>
        typeof piece !== "string" && (props.leavesOutTickets || piece === props.saidAbove)
    const allPieces = splitAtTickets(props.subject, props.tickets)
    const pieces = allPieces
        .map((piece, position) =>
            typeof piece === "string" &&
            allPieces[position + 1] !== undefined &&
            isLeftOut(allPieces[position + 1] ?? "")
                ? piece.trimEnd()
                : piece,
        )
        .filter((piece) => !isLeftOut(piece))
    const namedOnlyInBody = props.tickets.filter((ticket) => !allPieces.includes(ticket) && !isLeftOut(ticket))

    return (
        <>
            {pieces.map((piece, position) => (
                // A subject's pieces never change order, so their position tells them apart.
                <Fragment key={position}>{typeof piece === "string" ? piece : mark(piece)}</Fragment>
            ))}
            {namedOnlyInBody.map((ticket) => (
                <Fragment key={ticket.identifier}> {mark(ticket)}</Fragment>
            ))}
        </>
    )
}

/** A row's files, under their guide's group titles when the commit has a guide and grouping is on. */
function FileList(props: {
    files: FileChange[]
    guideState: GuideState | undefined
    groupByGuide: boolean
    stateOf: (file: FileChange) => FileReviewState
    onShow: (path: string) => void
}) {
    const groups = groupFiles(props.files, props.guideState, props.groupByGuide)
    const calloutLevels = worstCalloutByPath(props.guideState)

    return (
        <ul className={styles.files}>
            {groups.map((group) => (
                <Fragment key={group.title ?? ""}>
                    {group.title && (
                        <li className={styles.groupTitle}>
                            {group.title}
                            {group.attention === "close" && <span className={styles.closeMark}>look closely</span>}
                        </li>
                    )}
                    {group.files.map((file) => {
                        const { directory, name } = splitPath(file.path)

                        return (
                            <li key={file.path}>
                                <button
                                    type="button"
                                    className={styles.file}
                                    tabIndex={-1}
                                    title={file.path}
                                    onClick={() => props.onShow(file.path)}
                                >
                                    <StateIcon file={props.stateOf(file)} />
                                    <span className={styles.fileName}>{name}</span>
                                    {calloutLevels.get(file.path) && (
                                        <span
                                            className={`${styles.calloutDot} ${styles[calloutLevels.get(file.path) ?? "info"]}`}
                                            title={`The guide has a ${calloutLevels.get(file.path)} callout on this file`}
                                        />
                                    )}
                                    <PathText path={directory} className={styles.fileDirectory} />
                                </button>
                            </li>
                        )
                    })}
                </Fragment>
            ))}
        </ul>
    )
}

const CALLOUT_ORDER: CalloutLevel[] = ["info", "warning", "danger"]

/** The most serious callout level the guide gives each file, for the dot beside its name. */
function worstCalloutByPath(guideState: GuideState | undefined): Map<string, CalloutLevel> {
    const levels = new Map<string, CalloutLevel>()
    if (guideState?.status !== "ready") {
        return levels
    }

    for (const callout of guideState.guide.callouts) {
        if (callout.path === null) {
            continue
        }

        const known = levels.get(callout.path)
        if (known === undefined || CALLOUT_ORDER.indexOf(callout.level) > CALLOUT_ORDER.indexOf(known)) {
            levels.set(callout.path, callout.level)
        }
    }

    return levels
}

function ProgressBar(props: { progress: Progress }) {
    const { reviewed, total } = props.progress
    const percent = total === 0 ? 0 : Math.round((reviewed / total) * 100)

    return (
        <div className={styles.progress}>
            <div
                className={styles.progressTrack}
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
            >
                <div className={styles.progressFill} style={{ width: `${percent}%` }} />
            </div>
            <span className={styles.progressLabel}>
                {reviewed} of {total} reviewed
            </span>
        </div>
    )
}
