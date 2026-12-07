import {
    Fragment,
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type FocusEvent,
    type KeyboardEvent,
    type ReactNode,
} from "react"

import { isWaitingToBeSent, type Note } from "../../shared/note"
import type { PullRequestOverview } from "../../shared/pullRequest"
import {
    shownGuideOf,
    type CalloutLevel,
    type CommitSummary,
    type FileChange,
    type GuideState,
    type ReadyReviewSnapshot,
    type UnpushedChapter,
} from "../../shared/review"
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
import { ScreensIcon, SparkIcon } from "../icons"
import { Keys } from "../Keys"
import { PathText } from "../PathText"

import styles from "./CommitRail.module.css"
import { chaptersOf, foldRail, type RailChapter, type RailGroup, type RailPiece } from "./folds"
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
    /** Whether neighbouring settled chapters are folded into one row. */
    foldsReviewed: boolean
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
    /** Opens the dialog that takes the screens of the review's commits. */
    onAskForScreens: () => void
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
    /** What Claude's changes did to a chapter, while they are not pushed. Undefined for one the branch has as it is. */
    const unpushedOf = (commit: CommitSummary): UnpushedChapter | undefined =>
        snapshot.unpushed?.chapters[commit.changeKey]
    /** The change keys of folded chapters shown again by a click. A fold that holds any of them is open. */
    const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set())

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

    function followFocus(event: FocusEvent<HTMLOListElement>): void {
        hasKeyboardInList.current = event.target.matches(":focus-visible")
        setFocusedSha(event.target.closest<HTMLElement>("li[data-sha]")?.dataset.sha ?? null)
    }

    function moveInList(event: KeyboardEvent<HTMLOListElement>): void {
        const focused = document.activeElement as HTMLElement | null
        const stops = [
            ...event.currentTarget.querySelectorAll<HTMLElement>(`.${styles.rowMain}, .${styles.file}, [data-fold]`),
        ]
        const position = focused ? stops.indexOf(focused) : -1
        const hasModifier = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        if (!hasKeyboardInList.current || !focused || position < 0 || hasModifier) {
            return
        }

        const chapter = focused.closest<HTMLElement>("li[data-sha]")
        const commit = snapshot.commits.find((candidate) => candidate.sha === chapter?.dataset.sha)
        const isRow = focused.classList.contains(styles.rowMain ?? "")
        // On a fold, right shows its chapters and left folds them again.
        const fold = focused.dataset.fold === undefined ? undefined : pieces[Number(focused.dataset.fold)]
        const moves: Record<string, number> = {
            ArrowDown: position + 1,
            ArrowUp: position - 1,
            Home: 0,
            End: stops.length - 1,
        }
        const destination = moves[event.key]
        if (destination !== undefined) {
            stops[destination]?.focus()
        } else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && fold) {
            setPieceUnfolded(fold, event.key === "ArrowRight")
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

        // A neighbour folded away is not there for the line to run on to.
        const isSame = (neighbour: number): boolean =>
            shownNumbers.has(neighbour) && ticketOfChapter[neighbour - 1]?.identifier === ticket.identifier
        const joins = [isSame(number - 1) ? styles.joinsAbove : "", isSame(number + 1) ? styles.joinsBelow : ""]

        return {
            className: [styles.ofTicket, ...joins].join(" "),
            style: { "--ticket-color": ticket.stateColor } as CSSProperties,
        }
    }

    /** What the rail says of a chapter beside its subject. */
    function factsOf(commit: CommitSummary): ChapterFacts {
        return {
            progress: commitProgress(markIndex, commit),
            unsentNotes: props.notes.filter(
                (note) => note.commit.changeKey === commit.changeKey && isWaitingToBeSent(note),
            ).length,
            openThreads: props.threads.filter(
                (thread) => !thread.isResolved && thread.place?.changeKey === commit.changeKey,
            ).length,
        }
    }

    // Ungrouped, the chapters are one run with no heading.
    const runs = props.groupByTicket
        ? runsByTicket(snapshot.commits, props.tickets)
        : [{ ticket: null, chapters: snapshot.commits.map((commit, position) => ({ commit, number: position + 1 })) }]
    const groups: RailGroup[] = runs.map((run) => ({
        ticket: run.ticket,
        chapters: run.chapters.map(({ commit, number }) => ({
            commit,
            number,
            // The open chapter stays out of a fold, and joins one once another chapter is opened. So does one
            // Claude added or changed, which is told apart from the branch's own for as long as it is not pushed.
            isFoldable: !isCommitOpen(commit) && isChapterSettled(factsOf(commit)) && !unpushedOf(commit),
        })),
    }))
    const pieces = foldRail(groups, { hasHeadings: props.groupByTicket, isFolding: props.foldsReviewed })
    const isUnfolded = (piece: RailPiece): boolean =>
        chaptersOf(piece).some((chapter) => unfolded.has(chapter.commit.changeKey))
    const shownChapters = pieces.flatMap((piece) =>
        piece.kind === "chapter" || isUnfolded(piece) ? chaptersOf(piece) : [],
    )
    const shownNumbers = new Set(shownChapters.map((chapter) => chapter.number))
    const shownShas = shownChapters.map((chapter) => chapter.commit.sha)
    const tabStopSha = [focusedSha, openSha].find((sha) => sha !== null && shownShas.includes(sha)) ?? shownShas[0]
    // With every chapter folded away, Tab lands on the first fold instead.
    const foldTabStop = tabStopSha === undefined ? pieces.findIndex((piece) => piece.kind === "fold") : -1
    const hasEveryGuide = snapshot.commits.every((commit) => props.guideStates[commit.changeKey]?.status === "ready")

    function setPieceUnfolded(piece: RailPiece, isShown: boolean): void {
        const keys = chaptersOf(piece).map((chapter) => chapter.commit.changeKey)
        setUnfolded((current) => {
            const next = new Set(current)
            for (const key of keys) {
                if (isShown) {
                    next.add(key)
                } else {
                    next.delete(key)
                }
            }

            return next
        })
    }

    function renderHeading(group: RailGroup): ReactNode {
        // A run about no ticket has no heading, only a line that sets it off from the last one.
        return (
            <li
                key={`heading-${group.chapters[0]?.commit.sha}`}
                className={group.ticket ? styles.ticketHeading : styles.ticketBreak}
            >
                {group.ticket && (
                    <>
                        <TicketDot ticket={group.ticket} />
                        <span className={styles.ticketId}>{group.ticket.identifier}</span>
                        <span className={styles.ticketTitle} title={group.ticket.title}>
                            {group.ticket.title}
                        </span>
                    </>
                )}
            </li>
        )
    }

    function renderChapter(chapter: RailChapter, group: RailGroup): ReactNode {
        const { commit, number } = chapter
        const facts = factsOf(commit)

        return (
            <li key={commit.sha} data-sha={commit.sha} {...stripeOf(number)}>
                <CommitRow
                    number={number}
                    isTabStop={commit.sha === tabStopSha}
                    subject={commit.subject}
                    tickets={ticketsOfCommit(commit, props.tickets)}
                    saidAbove={props.groupByTicket ? group.ticket : null}
                    openThreads={facts.openThreads}
                    unsentNotes={facts.unsentNotes}
                    progress={facts.progress}
                    guideStatus={props.guideStates[commit.changeKey]?.status}
                    unpushed={unpushedOf(commit)?.kind}
                    isOpen={isCommitOpen(commit) && !props.isOverviewOpen}
                    isExpanded={isCommitExpanded(commit)}
                    onOpen={() => props.onPinCommit(commit.sha)}
                    onToggleExpanded={() => props.onSetExpanded([commit.changeKey], !isCommitExpanded(commit))}
                />
                {isCommitExpanded(commit) && (
                    <FileList
                        files={commit.files}
                        guideState={props.guideStates[commit.changeKey]}
                        groupByGuide={props.groupByGuide}
                        // In a chapter Claude added every file is its own, which the chapter's row says already.
                        claudePaths={unpushedOf(commit)?.kind === "rewritten" ? unpushedOf(commit)?.paths : undefined}
                        stateOf={(file) => fileReviewState(markIndex, file, commit.subject)}
                        onShow={(path) => props.onShowFile(commit.sha, path)}
                    />
                )}
            </li>
        )
    }

    function renderPiece(piece: RailPiece, index: number): ReactNode {
        if (piece.kind === "heading") {
            return renderHeading(piece.group)
        }
        if (piece.kind === "chapter") {
            return renderChapter(piece.chapter, piece.group)
        }

        const isShown = isUnfolded(piece)
        const chapters = chaptersOf(piece)

        return (
            <Fragment key={`fold-${chapters[0]?.commit.sha}`}>
                <li>
                    <FoldRow
                        chapters={chapters}
                        tickets={
                            piece.entries.filter((entry) => entry.kind === "heading" && entry.group.ticket).length
                        }
                        index={index}
                        isUnfolded={isShown}
                        isTabStop={index === foldTabStop}
                        onToggle={() => setPieceUnfolded(piece, !isShown)}
                    />
                </li>
                {isShown &&
                    piece.entries.map((entry) =>
                        entry.kind === "heading"
                            ? renderHeading(entry.group)
                            : renderChapter(entry.chapter, entry.group),
                    )}
            </Fragment>
        )
    }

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
                    <button type="button" onClick={props.onAskForScreens}>
                        <ScreensIcon />
                        Take screens <Keys>⇧S</Keys>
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
                {pieces.map(renderPiece)}
            </ol>
        </nav>
    )
}

/** What the rail says of a chapter beside its subject. */
type ChapterFacts = { progress: Progress; unsentNotes: number; openThreads: number }

/**
 * Whether a chapter is done with: every file reviewed, and nothing of the reader's waiting in it, no note not
 * sent yet and no thread on GitHub open.
 */
function isChapterSettled(facts: ChapterFacts): boolean {
    const { progress } = facts

    return (
        progress.total > 0 &&
        progress.reviewed === progress.total &&
        facts.unsentNotes === 0 &&
        facts.openThreads === 0
    )
}

/** Progress that draws the filled check, for a fold of reviewed chapters. */
const ALL_REVIEWED: Progress = { reviewed: 1, changed: 0, total: 1 }

/**
 * Settled chapters next to each other, folded into one row that shows them again. It has a check where a chapter
 * has its arrow, and no arrow: the arrow beside a chapter shows its files, and one here would read as the same.
 */
function FoldRow(props: {
    chapters: RailChapter[]
    /** How many tickets' headings the fold took in, when it runs on over whole tickets. */
    tickets: number
    /** The fold's place among the rail's pieces, by which the keys of the list find it. */
    index: number
    isUnfolded: boolean
    /** True when every chapter is folded away, and Tab lands on the first fold instead. */
    isTabStop: boolean
    onToggle: () => void
}) {
    const first = props.chapters[0]?.number ?? 0
    const last = props.chapters.at(-1)?.number ?? first
    const range = first === last ? String(first) : `${first}–${last}`
    const files = props.chapters.reduce((sum, chapter) => sum + chapter.commit.files.length, 0)
    const size =
        props.tickets > 0
            ? `${props.tickets} ${props.tickets === 1 ? "ticket" : "tickets"}`
            : `${files} ${files === 1 ? "file" : "files"}`

    return (
        <button
            type="button"
            className={`${styles.fold} ${props.isUnfolded ? styles.unfolded : ""}`}
            data-fold={props.index}
            tabIndex={props.isTabStop ? 0 : -1}
            aria-expanded={props.isUnfolded}
            aria-label={`${props.isUnfolded ? "Fold" : "Show"} chapters ${range}, reviewed`}
            onClick={props.onToggle}
        >
            <span className={styles.foldMark}>
                <StateIcon progress={ALL_REVIEWED} />
            </span>
            <span className={styles.foldText}>{range} reviewed</span>
            <span className={styles.foldSize}>{size}</span>
            <span className={styles.foldAction}>{props.isUnfolded ? "Fold" : "Show"}</span>
        </button>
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
    /** What Claude's changes did to the chapter, while they are not pushed: added it, or rewrote it. */
    unpushed: UnpushedChapter["kind"] | undefined
    isOpen: boolean
    isExpanded: boolean
    /** True for the one row of the list that Tab lands on. The others are reached from it with the arrows. */
    isTabStop: boolean
    onOpen: () => void
    onToggleExpanded: () => void
}) {
    const { progress } = props
    // A settled chapter steps back, so that in a long review the chapters still to read stand out. The open one is
    // left as it is.
    const isSettled = !props.isOpen && isChapterSettled(props)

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
                    {props.unpushed && (
                        <span
                            className={`${styles.notes} ${styles.unpushed}`}
                            title={
                                props.unpushed === "added"
                                    ? "Claude added this chapter. It is not pushed."
                                    : "Claude changed this chapter. The change is not pushed."
                            }
                        >
                            {props.unpushed === "added" ? "new" : "changed"}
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
    /** The files Claude's changes left different from what the branch has, in a chapter they rewrote. */
    claudePaths: readonly string[] | undefined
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
                                    {props.claudePaths?.includes(file.path) && (
                                        <span
                                            className={`${styles.calloutDot} ${styles.byClaude}`}
                                            title="Claude changed this file. The change is not pushed."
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
    const shown = shownGuideOf(guideState)
    if (shown === null) {
        return levels
    }

    for (const callout of shown.guide.callouts) {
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
