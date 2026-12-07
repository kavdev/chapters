import { useMutation, useQuery } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"

import {
    DEFAULT_SETTINGS,
    MAX_RAIL_WIDTH,
    MIN_RAIL_WIDTH,
    type CommitSummary,
    type FileChange,
    type FileMark,
    type GuideState,
    type ReadyReviewSnapshot,
    type Settings,
    type SettingsPatch,
    type ViewState,
} from "../../shared/review"
import { buildMarkIndex, commitProgress, fileReviewState, reviewProgress } from "../../shared/reviewState"
import type { ScreensState } from "../../shared/screens"
import { placeIn, type Dependency } from "../../shared/stack"
import type { ReviewTicket } from "../../shared/ticket"
import type { Note } from "../../shared/note"
import type { ConversationEntry } from "../../shared/pullRequest"
import { parseCommitComment, type ReviewThread } from "../../shared/reviewThread"
import { queryClient, trpc } from "../api"
import { shortRef } from "../format"
import { MessagePage } from "../MessagePage"
import { useIsPhone, usePhoneDiffStyle } from "../phone"
import { LoadingArea } from "../Skeleton"
import { useShortcuts } from "../useShortcuts"

import { ChangePane } from "./ChangePane"
import { ChangesBar } from "./changes/ChangesBar"
import { ChangesDialog } from "./changes/ChangesDialog"
import { actionableNotes, whyNotStartable } from "./changes/changes"
import { PushDialog } from "./changes/PushDialog"
import { CommitRail } from "./CommitRail"
import { groupFiles } from "./guides/fileGroups"
import { GuideDialog } from "./guides/GuideDialog"
import { RecipeMissingDialog } from "./screens/RecipeMissingDialog"
import { ScreensDialog } from "./screens/ScreensDialog"
import {
    foldKey,
    initialPinnedCommit,
    isCurrent,
    pinCommit,
    successorOf,
    toRememberedSelection,
    type PinnedCommit,
} from "./pinnedCommit"
import { ProjectDialog } from "./project/ProjectDialog"
import { PullRequestPage } from "./pullRequest/PullRequestPage"
import { commitCommentId } from "./notes/CommitCommentCard"
import { NotesProvider, type NotesContextValue } from "./notes/NotesContext"
import { watchAskKey } from "./notes/askKey"
import { NotesDialog } from "./notes/NotesDialog"
import { OpenThreads } from "./notes/OpenThreads"
import { orderNotes } from "./notes/noteOrder"
import type { NoteWalk, NoteWalkControls } from "./notes/NoteWalkBar"
import { stackLink } from "./pullRequest/stackLink"
import { offersOfMark, ticketsOfCommit, type TicketOffer } from "./tickets/tickets"
import { TicketMoveDialog } from "./tickets/TicketMoveDialog"
import { RailSheet } from "./RailSheet"
import styles from "./ReviewScreen.module.css"

/** How long the selection and folds sit unchanged before they are saved. */
const SAVE_VIEW_STATE_AFTER_MILLISECONDS = 400

/**
 * How often GitHub is asked about the pull request while the page is on screen. Each answer also brings the
 * review's commits in step with GitHub, so this is how soon a push by someone else shows up here.
 */
const READ_PULL_REQUEST_EVERY_MILLISECONDS = 60_000

/** How often Linear is asked where the review's tickets stand. Someone else moves one a few times a day. */
const READ_TICKETS_EVERY_MILLISECONDS = 60_000

/** How often GitHub is asked for the branch after a push of Claude's changes, until it shows them. */
const LOOK_FOR_PUSH_EVERY_MILLISECONDS = 5_000

const NO_TICKETS: readonly ReviewTicket[] = []
const NO_NOTES: readonly Note[] = []
const NO_DEPENDENCIES: readonly Dependency[] = []
const NO_THREADS: readonly ReviewThread[] = []

/**
 * Whether the page is on screen because it was reloaded, or returned to with Back, and not because a link to it
 * was opened. A review of a pull request opens on the pull request's overview; a reload returns to where the
 * reader was.
 */
function wasPageReloaded(): boolean {
    const [navigation] = performance.getEntriesByType("navigation")

    return navigation instanceof PerformanceNavigationTiming && navigation.type !== "navigate"
}

/** The note a link to the review names, as `#review=<id>&note=<note id>`. */
function readLinkedNote(): string | null {
    return new URLSearchParams(window.location.hash.slice(1)).get("note")
}

/**
 * Loads a review and shows it. Everything below this component can assume the data is there.
 *
 * `wasLinkedTo` is true when the review was reached by a link inside the page, from another review. It then
 * opens as a link to it does, on the overview, even in a tab that was reloaded earlier.
 */
export function ReviewScreen(props: { reviewId: string; wasLinkedTo: boolean }) {
    const { reviewId } = props
    const snapshotQuery = useQuery(trpc.reviews.snapshot.queryOptions({ reviewId }))
    const marksQuery = useQuery(trpc.marks.list.queryOptions({ reviewId }))
    const settingsQuery = useQuery(trpc.settings.read.queryOptions())
    const guidesQuery = useQuery(trpc.guides.list.queryOptions({ reviewId }))
    const screensQuery = useQuery(trpc.screens.list.queryOptions({ reviewId }))
    // Read once: after that the page itself is the source of the selection and folds, and only writes them.
    const viewStateQuery = useQuery(trpc.reviews.viewState.queryOptions({ reviewId }, { staleTime: Infinity }))

    // Asked for together with the review itself, so the last reading of a pull request is already here when the
    // review is drawn, and its overview never starts out as placeholders on a reload.
    useQuery(trpc.pullRequest.lastOverview.queryOptions({ reviewId }, { staleTime: Infinity }))
    // The pull request's stack takes GitHub a few seconds, and what the overview offers to do next waits for it.
    // Asked for now, it is on its way while the review itself is still being read.
    useQuery(trpc.pullRequest.stack.queryOptions({ reviewId }, { staleTime: 10_000 }))

    const failure = snapshotQuery.error ?? marksQuery.error ?? viewStateQuery.error
    if (failure) {
        return (
            <MessagePage title="This review could not be loaded">
                <p>{failure.message}</p>
            </MessagePage>
        )
    }

    const snapshot = snapshotQuery.data
    if (!snapshot || !marksQuery.data || !viewStateQuery.data) {
        return <LoadingArea>Loading the review…</LoadingArea>
    }
    if (snapshot.status === "unavailable") {
        return (
            <MessagePage title={snapshot.review.title}>
                <p>{snapshot.reason}</p>
            </MessagePage>
        )
    }

    const initialPinned = initialPinnedCommit(snapshot, viewStateQuery.data, buildMarkIndex(marksQuery.data))
    if (!initialPinned) {
        return (
            <MessagePage title={snapshot.review.title}>
                <p>There are no commits to review here: the head has nothing the base doesn't.</p>
            </MessagePage>
        )
    }

    return (
        <ReviewWorkspace
            snapshot={snapshot}
            marks={marksQuery.data}
            settings={settingsQuery.data ?? DEFAULT_SETTINGS}
            guideStates={guidesQuery.data ?? {}}
            screensStates={screensQuery.data ?? {}}
            initialPinned={initialPinned}
            initialViewState={viewStateQuery.data}
            wasLinkedTo={props.wasLinkedTo}
        />
    )
}

type ReviewWorkspaceProps = {
    snapshot: ReadyReviewSnapshot
    marks: FileMark[]
    settings: Settings
    /** The guide state of each commit that has one, by the commit's change key. */
    guideStates: Record<string, GuideState>
    /** The screens of each commit they were asked for, by the commit's change key. */
    screensStates: Record<string, ScreensState>
    /** The commit to open on. Read once, when the review is first shown. */
    initialPinned: PinnedCommit
    initialViewState: ViewState
    /** True when a link inside the page led here from another review. */
    wasLinkedTo: boolean
}

/** The review itself: the rail, the open change, and the state that connects them. */
function ReviewWorkspace(props: ReviewWorkspaceProps) {
    const { snapshot, marks, settings, guideStates, screensStates } = props
    const reviewId = snapshot.review.id
    const markIndex = useMemo(() => buildMarkIndex(marks), [marks])

    const [pinned, setPinned] = useState(props.initialPinned)
    const [foldOverrides, setFoldOverrides] = useState(props.initialViewState.foldOverrides)
    const [railExpansion, setRailExpansion] = useState(props.initialViewState.railExpansion)
    /** The file the keyboard acts on. Remembered with the review, so a reload comes back to it. */
    const [currentPath, setCurrentPath] = useState(props.initialViewState.currentPath)
    // A request to bring a file into view. It starts as the remembered file, which is how a reload returns there.
    const [shownFile, setShownFile] = useState<{ path: string; request: number } | null>(() =>
        props.initialViewState.currentPath ? { path: props.initialViewState.currentPath, request: 1 } : null,
    )
    const isPinnedCurrent = isCurrent(pinned, snapshot)

    // The tab says which review it holds, in as few letters as a tab has room for: a pull request by its number,
    // a review of local refs by its branch.
    const { pullRequestNumber, headRef } = snapshot.review
    const tabTitle = pullRequestNumber === null ? shortRef(headRef) : `#${pullRequestNumber}`
    useEffect(() => {
        document.title = `${tabTitle} · Chapters`

        return () => {
            document.title = "Chapters"
        }
    }, [tabTitle])

    const isPullRequest = snapshot.review.kind === "pullRequest"
    const pullRequestQuery = useQuery(
        trpc.pullRequest.overview.queryOptions(
            { reviewId },
            { enabled: isPullRequest, refetchInterval: READ_PULL_REQUEST_EVERY_MILLISECONDS, staleTime: 10_000 },
        ),
    )
    // What GitHub said last time, kept by the server. It is on screen at once while GitHub is asked again.
    const lastPullRequestQuery = useQuery(
        trpc.pullRequest.lastOverview.queryOptions({ reviewId }, { enabled: isPullRequest, staleTime: Infinity }),
    )
    const pullRequest = pullRequestQuery.data ?? lastPullRequestQuery.data ?? undefined
    /** True while what is shown of the pull request is the last reading, and not what GitHub says now. */
    const isPullRequestStale = pullRequest !== undefined && pullRequestQuery.data == null
    const pullRequestError = pullRequestQuery.error?.message ?? null
    // The GitHub stack the pull request is part of. Asked as often as the pull request itself.
    const stackQuery = useQuery(
        trpc.pullRequest.stack.queryOptions(
            { reviewId },
            { enabled: isPullRequest, refetchInterval: READ_PULL_REQUEST_EVERY_MILLISECONDS, staleTime: 10_000 },
        ),
    )
    const stack = stackQuery.data ?? null
    // A stack that could not be read counts as none, so the pull request's actions are not held back by it.
    const isStackKnown = stackQuery.data !== undefined || stackQuery.isError
    const stackPlace = stack && pullRequestNumber !== null ? placeIn(stack, pullRequestNumber) : null
    // The pull request may wait on others outside of any GitHub stack: the ones its description says it depends
    // on, and, when it is in no stack, the one whose branch it is built on. They are asked for once GitHub has
    // said whether there is a stack, since the server's answer goes by that.
    const dependenciesQuery = useQuery(
        trpc.pullRequest.dependencies.queryOptions(
            { reviewId },
            {
                enabled: isPullRequest && isStackKnown,
                refetchInterval: READ_PULL_REQUEST_EVERY_MILLISECONDS,
                staleTime: 10_000,
            },
        ),
    )
    const dependencies = dependenciesQuery.data ?? NO_DEPENDENCIES
    // The review threads of the pull request on GitHub, each with the chapter it belongs in.
    const threadsQuery = useQuery(
        trpc.threads.list.queryOptions(
            { reviewId },
            { enabled: isPullRequest, refetchInterval: READ_PULL_REQUEST_EVERY_MILLISECONDS, staleTime: 10_000 },
        ),
    )
    const threads = threadsQuery.data?.threads ?? NO_THREADS
    // While the reader has a review started on GitHub, nothing is posted there from here.
    const pendingReviewUrl = threadsQuery.data?.hasPendingReview ? threadsQuery.data.url : null
    /**
     * The comments under the pull request that say which commit they are on, by the commit they belong to now:
     * the one with that SHA, or after a rebase the one with that subject.
     */
    const commitComments = useMemo(() => {
        const found: { changeKey: string; entry: ConversationEntry; words: string }[] = []
        for (const entry of pullRequest?.conversation ?? []) {
            const named = parseCommitComment(entry.body)
            const commit =
                named &&
                (snapshot.commits.find((candidate) => candidate.sha.startsWith(named.sha)) ??
                    snapshot.commits.find((candidate) => candidate.subject === named.subject))
            if (named && commit) {
                found.push({ changeKey: commit.changeKey, entry, words: named.words })
            }
        }

        return found
    }, [pullRequest, snapshot.commits])
    // Shift with an arrow goes up or down the stack, from the overview and from a commit alike.
    useShortcuts({
        "Shift+ArrowUp": () => {
            if (stackPlace?.above) {
                window.location.hash = stackLink(stackPlace.above, reviewId)
            }
        },
        "Shift+ArrowDown": () => {
            // Without a stack, down is the pull request this one's branch is built on.
            const below = stackPlace?.below ?? dependencies.find((each) => each.isBase)?.pullRequest
            if (below) {
                window.location.hash = stackLink(below, reviewId)
            }
        },
    })
    const ticketsQuery = useQuery(
        trpc.tickets.list.queryOptions({ reviewId }, { refetchInterval: READ_TICKETS_EVERY_MILLISECONDS }),
    )
    /** The Linear tickets the review's commits and its pull request name. Empty while Linear is not connected. */
    const tickets = ticketsQuery.data?.tickets ?? NO_TICKETS
    const pinnedTickets = useMemo(() => ticketsOfCommit(pinned.commit, tickets), [pinned, tickets])

    const notesQuery = useQuery(trpc.notes.list.queryOptions({ reviewId }))
    /** The reader's notes on the commits of the review. */
    const notes = notesQuery.data ?? NO_NOTES
    const messageChapters = useMemo(
        () =>
            snapshot.commits.map((commit, position) => ({
                number: position + 1,
                sha: commit.sha,
                subject: commit.subject,
                changeKey: commit.changeKey,
            })),
        [snapshot.commits],
    )
    /** A note to bring into view in the diff, as a row of the send dialog asks. The pane says when it has. */
    const [shownNote, setShownNote] = useState<{ noteId: string; request: number } | null>(null)
    const notesContext: NotesContextValue = {
        reviewId,
        shownNoteId: shownNote?.noteId ?? null,
        chapters: messageChapters,
        pendingReviewUrl,
        viewer: threadsQuery.data?.viewer ?? null,
        askModel: settings.askModel,
        askEffort: settings.askEffort,
        claudeReplies: settings.claudeReplies,
        onSetClaudeReplies: (claudeReplies) => saveSettings({ claudeReplies }),
        onOpenChapter: openCommit,
    }
    // The Linear projects the review's tickets are in. They change slowly; the dialog asks afresh when it opens.
    const projectsQuery = useQuery(
        trpc.projects.forReview.queryOptions({ reviewId }, { staleTime: 60_000, refetchInterval: 120_000 }),
    )
    const projects = projectsQuery.data
    const hasProject = (projects?.projects.length ?? 0) > 0
    const [isProjectOpen, setIsProjectOpen] = useState(false)
    const openProject = (): void => {
        setIsProjectOpen(true)
        void queryClient.invalidateQueries(trpc.projects.forReview.queryFilter({ reviewId }))
    }
    const [isSendingNotes, setIsSendingNotes] = useState(false)
    const openSendNotes = (): void => setIsSendingNotes(true)

    // The changes Claude makes for the notes: while it makes them, and after that until they are pushed or
    // discarded. While there are any, the review's commits are the branch with them.
    const changesQuery = useQuery(trpc.changes.state.queryOptions({ reviewId }))
    const changeState = changesQuery.data ?? null
    const startBlocker = useMemo(() => whyNotStartable(notes, changeState), [notes, changeState])
    const [isAskingForChanges, setIsAskingForChanges] = useState(false)
    const [isPushOpen, setIsPushOpen] = useState(false)
    // After a push the review waits for GitHub to show the branch with the changes. Asking GitHub is what brings
    // the pushed head in, and that ends the changes.
    const isWaitingForPush = changeState?.status === "pushed"
    useEffect(() => {
        if (!isWaitingForPush) {
            return
        }

        const timer = window.setInterval(() => {
            void queryClient.invalidateQueries(trpc.pullRequest.overview.queryFilter({ reviewId }))
            void queryClient.invalidateQueries(trpc.changes.state.queryFilter({ reviewId }))
        }, LOOK_FOR_PUSH_EVERY_MILLISECONDS)

        return () => window.clearInterval(timer)
    }, [isWaitingForPush, reviewId])
    const changesBar = changeState && (
        <ChangesBar
            // What the bar was asked and has yet to hear back about belongs to the state it was asked in.
            key={`${changeState.id}:${changeState.status}`}
            reviewId={reviewId}
            state={changeState}
            isPullRequest={isPullRequest}
            startBlocker={startBlocker}
            onMakeChanges={() => setIsAskingForChanges(true)}
            onPush={() => setIsPushOpen(true)}
        />
    )
    const pinnedNotes = useMemo(
        () => notes.filter((note) => note.commit.changeKey === pinned.commit.changeKey),
        [notes, pinned],
    )
    const pinnedThreads = useMemo(
        () => threads.filter((thread) => thread.place?.changeKey === pinned.commit.changeKey),
        [threads, pinned],
    )
    /** Each chapter's number, by what its commit changes, for saying where a thread is. */
    const chapterNumbers = useMemo(
        () => new Map(snapshot.commits.map((commit, position) => [commit.changeKey, position + 1])),
        [snapshot.commits],
    )
    /** Moves that marking files as reviewed offered, waiting for their dialog. They are offered one at a time. */
    const [ticketOffers, setTicketOffers] = useState<TicketOffer[]>([])
    const offer = ticketOffers[0]
    const offeredTicket = offer && tickets.find((ticket) => ticket.identifier === offer.identifier)
    /** The tickets offered "In Review" since the page loaded, which are not offered it again. */
    const offeredInReview = useRef(new Set<string>())

    /** Whether the pull request overview is shown in place of the open commit. */
    const [isOverviewOpen, setIsOverviewOpen] = useState(
        () =>
            isPullRequest && (wasPageReloaded() && !props.wasLinkedTo ? props.initialViewState.isOverviewOpen : true),
    )

    /**
     * Leaves the overview for a commit. The commit's pane is drawn anew, and it opens on the file asked for: the
     * one the reader was on when returning to the same commit, or the top for another commit.
     */
    function closeOverview(path: string | null): void {
        setShownFile((current) => (path ? { path, request: (current?.request ?? 0) + 1 } : null))
        setIsOverviewOpen(false)
    }

    /**
     * Opens a commit, from the rail, a key or the overview. Its files drop down in the rail with it, and stay
     * until they are hidden by hand: a reader who opens a chapter nearly always wants to see what is in it.
     */
    function openCommit(sha: string): void {
        if (isOverviewOpen) {
            closeOverview(isPinnedCurrent && pinned.commit.sha === sha ? currentPath : null)
        }
        setPinned((current) => pinCommit(snapshot, sha) ?? current)

        const commit = snapshot.commits.find((candidate) => candidate.sha === sha)
        if (commit) {
            setRailExpanded([commit.changeKey], true)
        }
    }

    /**
     * Opens the nearest commit after or before the open one that still has a file to review. In a long review
     * most neighbors are read already, and walking through them one by one is the slow way to the next that is
     * not.
     */
    function openUnreviewedCommit(step: 1 | -1): void {
        const from = snapshot.commits.findIndex((candidate) => candidate.sha === pinned.commit.sha)
        if (from < 0) {
            return
        }

        const onward = step === 1 ? snapshot.commits.slice(from + 1) : snapshot.commits.slice(0, from).reverse()
        const unreviewed = onward.find((candidate) => {
            const progress = commitProgress(markIndex, candidate)

            return progress.reviewed < progress.total
        })
        if (unreviewed) {
            openCommit(unreviewed.sha)
        }
    }

    /**
     * Brings a note into view where it sits: opens its chapter, unfolds its file, and has the pane scroll to it.
     * A note whose commit has left the review has no place to show.
     */
    function showNote(note: Note): void {
        const commit =
            snapshot.commits.find((candidate) => candidate.changeKey === note.commit.changeKey) ??
            snapshot.commits.find((candidate) => candidate.subject === note.commit.subject)
        if (commit) {
            showInChapter(commit, note.path, note.id)
        }
    }

    /** Brings a GitHub thread into view in the chapter it was placed in. One with no place has nowhere to show. */
    function showThread(thread: ReviewThread): void {
        const commit = snapshot.commits.find((candidate) => candidate.changeKey === thread.place?.changeKey)
        if (commit) {
            showInChapter(commit, thread.path, thread.id)
        }
    }

    /** Brings a comment on a commit into view in that commit's chapter. */
    function showCommitComment(entry: ConversationEntry): void {
        const changeKey = commitComments.find(
            (each) => commitCommentId(each.entry) === commitCommentId(entry),
        )?.changeKey
        const commit = snapshot.commits.find((candidate) => candidate.changeKey === changeKey)
        if (commit) {
            showInChapter(commit, null, commitCommentId(entry))
        }
    }

    /** Opens a chapter, unfolds a file of it, and has the pane scroll to the card with an id and light it. */
    function showInChapter(commit: CommitSummary, path: string | null, cardId: string): void {
        if (!(isPinnedCurrent && pinned.commit.sha === commit.sha)) {
            setPinned((current) => pinCommit(snapshot, commit.sha) ?? current)
        }
        setRailExpanded([commit.changeKey], true)

        const file = commit.files.find((candidate) => candidate.path === path)
        if (file) {
            // A folded file hides its notes.
            setFoldOverrides((current) => ({ ...current, [foldKey(file)]: false }))
        }
        setShownFile((current) => (file ? { path: file.path, request: (current?.request ?? 0) + 1 } : null))
        setIsOverviewOpen(false)
        setShownNote((current) => ({ noteId: cardId, request: (current?.request ?? 0) + 1 }))
    }

    // The ask key turns "write a note" into "ask Claude" wherever a note can be started.
    useEffect(() => watchAskKey(), [])

    // A link to a note (`#review=…&note=…`), as `chapters note reply` prints one, opens on that note. The note
    // is then taken out of the address, so a reload stays where the reader has gone since.
    const [linkedNoteId, setLinkedNoteId] = useState(readLinkedNote)
    useEffect(() => {
        const follow = (): void => setLinkedNoteId(readLinkedNote())
        window.addEventListener("hashchange", follow)

        return () => window.removeEventListener("hashchange", follow)
    }, [])
    const latestShowNote = useRef(showNote)
    latestShowNote.current = showNote
    useEffect(() => {
        const linked = notes.find((note) => note.id === linkedNoteId)
        if (linked) {
            latestShowNote.current(linked)
            setLinkedNoteId(null)
            window.history.replaceState(null, "", `#review=${reviewId}`)
        }
    }, [notes, linkedNoteId, reviewId])

    /** The review's notes in the order they sit in it: the order they are gone through in, and listed in. */
    const orderedNotes = useMemo(
        () =>
            orderNotes(
                notes,
                snapshot.commits.map((commit) => ({
                    changeKey: commit.changeKey,
                    files: groupFiles(commit.files, guideStates[commit.changeKey], settings.groupByGuide).flatMap(
                        (group) => group.files,
                    ),
                })),
            ),
        [notes, snapshot.commits, guideStates, settings.groupByGuide],
    )

    /** The note in view while the reader goes through the notes one by one (`Shift+T`), or null while not. */
    const [walkNoteId, setWalkNoteId] = useState<string | null>(null)
    const walkIndex = walkNoteId === null ? -1 : orderedNotes.findIndex((note) => note.id === walkNoteId)
    const walkNote = orderedNotes[walkIndex]
    /** Where the note in view was among the notes, so that the one after it is known once it is deleted. */
    const walkPosition = useRef(0)
    useEffect(() => {
        if (walkNoteId === null) {
            return
        }

        const position = orderedNotes.findIndex((note) => note.id === walkNoteId)
        if (position >= 0) {
            walkPosition.current = position

            return
        }

        // The note in view is gone, deleted from the bar or from its card: the one after it takes its place, or
        // the one before it when it was the last. With none left, going through them is over.
        const next = orderedNotes[Math.min(walkPosition.current, orderedNotes.length - 1)]
        setWalkNoteId(next?.id ?? null)
        if (next) {
            latestShowNote.current(next)
        }
    }, [orderedNotes, walkNoteId])

    const removeNote = useMutation(
        trpc.notes.remove.mutationOptions({
            onSuccess: () => queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId })),
        }),
    )

    /** Brings a note into view as the one being gone through, which opens the bar when it isn't open. */
    function walkTo(note: Note | undefined): void {
        if (note) {
            setWalkNoteId(note.id)
            showNote(note)
        }
    }

    const walk: NoteWalk | null = walkNote
        ? {
              note: walkNote,
              position: walkIndex + 1,
              total: orderedNotes.length,
              chapterNumber: chapterNumbers.get(walkNote.commit.changeKey) ?? 0,
          }
        : null
    const noteWalk: NoteWalkControls = {
        walk,
        // Pressed again while going through them, the key only brings back the note in view: it never jumps.
        onStart: () => walkTo(walkNote ?? orderedNotes[0]),
        onStep: (step) => walkIndex >= 0 && walkTo(orderedNotes[walkIndex + step]),
        onShowAgain: () => walkNote && showNote(walkNote),
        onDelete: () => walkNote && removeNote.mutate({ noteIds: [walkNote.id] }),
        onStop: () => setWalkNoteId(null),
    }

    const { mutate: saveViewState } = useMutation(trpc.reviews.setViewState.mutationOptions())
    useEffect(() => {
        const viewState: ViewState = {
            selection: toRememberedSelection(pinned),
            foldOverrides,
            railExpansion,
            currentPath,
            isOverviewOpen,
        }
        const timer = window.setTimeout(() => {
            saveViewState({ reviewId, viewState })
            // Keep the cached copy current too, for when this screen is shown again without a page reload.
            queryClient.setQueryData(trpc.reviews.viewState.queryKey({ reviewId }), viewState)
        }, SAVE_VIEW_STATE_AFTER_MILLISECONDS)

        return () => window.clearTimeout(timer)
    }, [pinned, foldOverrides, railExpansion, currentPath, isOverviewOpen, reviewId, saveViewState])

    const marksKey = trpc.marks.list.queryKey({ reviewId })
    const { mutate: saveMarks } = useMutation(
        trpc.marks.set.mutationOptions({
            // Whether it worked or not, end on what the server holds.
            onSettled: () => queryClient.invalidateQueries({ queryKey: marksKey }),
        }),
    )

    /** Marks or unmarks diffs. The page shows the change at once, in the same tick as the click. */
    function setMarks(changed: FileMark[], reviewed: boolean): void {
        void queryClient.cancelQueries({ queryKey: marksKey })
        queryClient.setQueryData(marksKey, (current) => {
            const untouched = (current ?? []).filter(
                (mark) => !changed.some((change) => change.path === mark.path && change.diffKey === mark.diffKey),
            )

            return reviewed ? [...untouched, ...changed] : untouched
        })

        saveMarks({ reviewId, marks: changed, reviewed })
    }

    const { mutate: saveSettings } = useMutation(
        trpc.settings.update.mutationOptions({
            onMutate: (changes: SettingsPatch) => {
                queryClient.setQueryData(trpc.settings.read.queryKey(), (current) => ({
                    ...(current ?? DEFAULT_SETTINGS),
                    ...changes,
                }))
            },
        }),
    )

    // On a phone the diff has a layout of its own, one column unless switched, and the chapter list opens over the
    // review instead of standing beside it. The settings the desktop goes by are left as they are.
    const isPhone = useIsPhone()
    const [phoneDiffStyle, setPhoneDiffStyle] = usePhoneDiffStyle()
    const [isRailOpen, setIsRailOpen] = useState(false)
    const viewSettings: Settings = isPhone
        ? { ...settings, diffStyle: phoneDiffStyle, showRail: isRailOpen }
        : settings
    const showsRailColumn = !isPhone && settings.showRail

    /** Changes settings, except that on a phone the diff layout and the chapter list are the phone's own. */
    function changeSettings(changes: SettingsPatch): void {
        if (!isPhone) {
            saveSettings(changes)

            return
        }

        const { diffStyle, showRail, ...others } = changes
        if (diffStyle) {
            setPhoneDiffStyle(diffStyle)
        }
        if (showRail !== undefined) {
            setIsRailOpen(showRail)
        }
        if (Object.keys(others).length > 0) {
            saveSettings(others)
        }
    }

    /** Each chapter's progress, for the strip that stands for the chapters on a phone. */
    const chapterProgress = useMemo(
        () => snapshot.commits.map((commit) => commitProgress(markIndex, commit)),
        [snapshot.commits, markIndex],
    )

    // The rail's width: as it is being dragged right now, or as it was last left, or its usual share of the window.
    const workspace = useRef<HTMLDivElement>(null)
    const [draggedWidth, setDraggedWidth] = useState<number | null>(null)
    const railWidth = draggedWidth ?? settings.railWidth

    /** The width the rail gets when its edge is dragged to a place across the window, kept within its limits. */
    function widthAt(clientX: number): number {
        const bounds = workspace.current?.getBoundingClientRect()
        const widest = Math.min(MAX_RAIL_WIDTH, Math.round((bounds?.width ?? 1200) * 0.6))

        return Math.max(MIN_RAIL_WIDTH, Math.min(widest, Math.round(clientX - (bounds?.left ?? 0))))
    }

    const { mutate: writeGuides } = useMutation(trpc.guides.generate.mutationOptions())
    const pinnedGuide = guideStates[pinned.commit.changeKey]
    const groups = useMemo(
        () => groupFiles(pinned.commit.files, pinnedGuide, settings.groupByGuide),
        [pinned, pinnedGuide, settings.groupByGuide],
    )
    /**
     * The guide dialog, when it is open, with the chapters it opens ticked (by change key). Every "write guide"
     * button opens it, so a guide is never started without the model being shown first.
     */
    const [guideRequest, setGuideRequest] = useState<{ selection: string[] } | null>(null)

    const { mutate: takeScreens } = useMutation(trpc.screens.generate.mutationOptions())
    const { mutate: stopScreens } = useMutation(trpc.screens.cancel.mutationOptions())
    const pinnedScreens = screensStates[pinned.commit.changeKey]
    /** The chapters the screens dialog opens with ticked, while it is open. */
    const [screensRequest, setScreensRequest] = useState<{ selection: string[] } | null>(null)
    // Read with the review, so the dialog knows at once whether the repository has a recipe. A recipe is written
    // outside the page, which hears nothing of it, so it is read again each time the dialog opens.
    const { data: hasScreensRecipe, refetch: readScreensRecipe } = useQuery(
        trpc.screens.hasRecipe.queryOptions({ reviewId }),
    )
    const isAskingForScreens = screensRequest !== null
    useEffect(() => {
        if (isAskingForScreens) {
            void readScreensRecipe()
        }
    }, [isAskingForScreens, readScreensRecipe])

    /** Whether a chapter lists its files in the rail: as set by hand, or else only while it is the open one. */
    const isRailExpanded = (commit: CommitSummary): boolean =>
        railExpansion[commit.changeKey] ?? (isPinnedCurrent && pinned.commit.sha === commit.sha)

    const allChangeKeys = snapshot.commits.map((commit) => commit.changeKey)
    const toggleAllRailFiles = (): void => setRailExpanded(allChangeKeys, !snapshot.commits.every(isRailExpanded))
    const askForAllGuides = (): void => setGuideRequest({ selection: allChangeKeys })
    // Screens take minutes a chapter, so from the rail only the chapters that have none yet start ticked.
    const askForMissingScreens = (): void =>
        setScreensRequest({ selection: allChangeKeys.filter((changeKey) => screensStates[changeKey] === undefined) })

    function setRailExpanded(changeKeys: string[], isExpanded: boolean): void {
        setRailExpansion((current) => ({
            ...current,
            ...Object.fromEntries(changeKeys.map((changeKey) => [changeKey, isExpanded])),
        }))
    }

    const stateOfFile = useCallback(
        (file: FileChange) => fileReviewState(markIndex, file, pinned.commit.subject),
        [markIndex, pinned],
    )

    /**
     * The commit a file was in when it was last marked as reviewed in this chapter, when its diff has changed
     * since. Null when there is no such mark, or it is of the commit on screen.
     */
    function reviewedShaOf(file: FileChange): string | null {
        const earlierMark = marks.findLast(
            (mark) =>
                mark.path === file.path &&
                mark.commitSubject === pinned.commit.subject &&
                mark.diffKey !== file.diffKey &&
                mark.commitSha !== null &&
                mark.commitSha !== pinned.commit.sha,
        )

        return earlierMark?.commitSha ?? null
    }

    function toggleReviewed(file: FileChange): void {
        const mark: FileMark = {
            path: file.path,
            diffKey: file.diffKey,
            commitSubject: pinned.commit.subject,
            commitSha: pinned.commit.sha,
        }
        const isBecomingReviewed = stateOfFile(file) !== "reviewed"
        setMarks([mark], isBecomingReviewed)

        // Marking a file of a ticket's chapters is the moment to offer moving the ticket on.
        if (isBecomingReviewed && isPinnedCurrent) {
            const offers = offersOfMark(
                snapshot,
                tickets,
                markIndex,
                { commitSha: pinned.commit.sha, path: file.path },
                offeredInReview.current,
            )
            for (const offered of offers) {
                if (offered.move === "inReview") {
                    offeredInReview.current.add(offered.identifier)
                }
            }
            setTicketOffers((current) => [...current, ...offers])
        }

        // Let the file follow its new state: reviewed files fold, unreviewed ones open.
        setFoldOverrides((current) => {
            const { [foldKey(file)]: _removed, ...remaining } = current

            return remaining
        })
    }

    /** Runs what the rail asks for. On a phone the rail is over the review, and goes so the review shows. */
    const fromRail =
        <Args extends unknown[]>(action: (...args: Args) => void) =>
        (...args: Args): void => {
            setIsRailOpen(false)
            action(...args)
        }
    const rail = (
        <CommitRail
            snapshot={snapshot}
            markIndex={markIndex}
            pinned={pinned}
            isPinnedCurrent={isPinnedCurrent}
            guideStates={guideStates}
            groupByGuide={settings.groupByGuide}
            groupByTicket={settings.groupByTicket}
            foldsReviewed={settings.foldReviewed}
            expansion={railExpansion}
            tickets={tickets}
            notes={notes}
            threads={threads}
            onSendNotes={fromRail(openSendNotes)}
            onShowProject={hasProject ? fromRail(openProject) : undefined}
            pullRequest={isPullRequest ? { overview: pullRequest, error: pullRequestError } : null}
            isOverviewOpen={isOverviewOpen}
            onOpenOverview={fromRail(() => setIsOverviewOpen(true))}
            onAskForGuides={fromRail(askForAllGuides)}
            onAskForScreens={fromRail(askForMissingScreens)}
            onSetExpanded={setRailExpanded}
            onPinCommit={fromRail(openCommit)}
            onShowFile={fromRail((sha: string, path: string) => {
                // A file of another commit opens that commit first. One already open stays as it is, so its diff
                // is not swapped for a newer version by a click in the rail.
                if (!(isPinnedCurrent && pinned.commit.sha === sha)) {
                    setPinned((current) => pinCommit(snapshot, sha) ?? current)
                }
                setShownFile((current) => ({ path, request: (current?.request ?? 0) + 1 }))
                setIsOverviewOpen(false)
            })}
        />
    )

    return (
        <NotesProvider value={notesContext}>
            <div
                ref={workspace}
                className={`${styles.workspace} ${showsRailColumn ? "" : styles.withoutRail}`}
                style={railWidth === null ? undefined : ({ "--rail-width": `${railWidth}px` } as CSSProperties)}
            >
                {showsRailColumn && rail}
                {isPhone && isRailOpen && <RailSheet onClose={() => setIsRailOpen(false)}>{rail}</RailSheet>}
                {showsRailColumn && (
                    <div
                        className={`${styles.resizer} ${draggedWidth === null ? "" : styles.dragging}`}
                        role="separator"
                        aria-orientation="vertical"
                        aria-label="The width of the chapter list"
                        title="Drag to make the chapter list wider or narrower. Double-click to set it back."
                        onPointerDown={(event) => {
                            event.currentTarget.setPointerCapture(event.pointerId)
                            setDraggedWidth(widthAt(event.clientX))
                        }}
                        onPointerMove={(event) => {
                            if (draggedWidth !== null) {
                                setDraggedWidth(widthAt(event.clientX))
                            }
                        }}
                        onPointerUp={() => {
                            if (draggedWidth !== null) {
                                saveSettings({ railWidth: draggedWidth })
                                setDraggedWidth(null)
                            }
                        }}
                        onPointerCancel={() => setDraggedWidth(null)}
                        onDoubleClick={() => saveSettings({ railWidth: null })}
                    />
                )}
                {isOverviewOpen ? (
                    <PullRequestPage
                        reviewId={reviewId}
                        overview={pullRequest}
                        error={pullRequestError}
                        isStale={isPullRequestStale}
                        title={snapshot.review.title}
                        progress={reviewProgress(markIndex, snapshot)}
                        tickets={tickets}
                        stack={stack}
                        isStackKnown={isStackKnown}
                        dependencies={dependencies}
                        threads={threads}
                        chapterNumbers={chapterNumbers}
                        onShowThread={showThread}
                        chapterOfComment={(entry) => {
                            const found = commitComments.find(
                                (each) => commitCommentId(each.entry) === commitCommentId(entry),
                            )

                            return (found && chapterNumbers.get(found.changeKey)) ?? null
                        }}
                        onShowComment={showCommitComment}
                        projects={projects}
                        onToggleAllRailFiles={toggleAllRailFiles}
                        onAskForGuides={askForAllGuides}
                        onAskForScreens={askForMissingScreens}
                        onSendNotes={openSendNotes}
                        onGoThroughNotes={noteWalk.onStart}
                        onShowProject={hasProject ? openProject : undefined}
                        settings={viewSettings}
                        commitNumber={pinned.position + 1}
                        onClose={() => closeOverview(currentPath)}
                        onGoToChapter={(number) => {
                            const commit = snapshot.commits[number - 1]
                            if (commit) {
                                openCommit(commit.sha)
                            }
                        }}
                        onChangeSettings={changeSettings}
                        changesBar={changesBar}
                    />
                ) : (
                    <ChangePane
                        snapshot={snapshot}
                        changesBar={changesBar}
                        pinned={pinned}
                        isPinnedCurrent={isPinnedCurrent}
                        settings={viewSettings}
                        chapterProgress={chapterProgress}
                        reviewProgress={reviewProgress(markIndex, snapshot)}
                        foldOverrides={foldOverrides}
                        shownFile={shownFile}
                        groups={groups}
                        guideState={pinnedGuide}
                        screensState={pinnedScreens}
                        tickets={pinnedTickets}
                        notes={pinnedNotes}
                        threads={pinnedThreads}
                        commitComments={commitComments.filter((each) => each.changeKey === pinned.commit.changeKey)}
                        isPullRequest={isPullRequest}
                        shownNote={shownNote}
                        onNoteShown={() => setShownNote(null)}
                        noteWalk={noteWalk}
                        onSendNotes={openSendNotes}
                        onShowProject={hasProject ? openProject : undefined}
                        currentPath={currentPath}
                        onSetCurrentPath={setCurrentPath}
                        onOpenOverview={isPullRequest ? () => setIsOverviewOpen(true) : undefined}
                        onAskForGuide={() => setGuideRequest({ selection: [pinned.commit.changeKey] })}
                        onAskForScreens={() => setScreensRequest({ selection: [pinned.commit.changeKey] })}
                        onCancelScreens={() => stopScreens({ reviewId, changeKey: pinned.commit.changeKey })}
                        onToggleRailFiles={() =>
                            setRailExpanded([pinned.commit.changeKey], !isRailExpanded(pinned.commit))
                        }
                        onToggleAllRailFiles={toggleAllRailFiles}
                        stateOfFile={stateOfFile}
                        reviewedShaOf={reviewedShaOf}
                        onUpdate={() => setPinned((current) => successorOf(current, snapshot) ?? current)}
                        onPinCommit={openCommit}
                        onPinUnreviewed={openUnreviewedCommit}
                        onSetFold={(file, isFolded) =>
                            setFoldOverrides((current) => ({ ...current, [foldKey(file)]: isFolded }))
                        }
                        onSetAllFolds={(files, isFolded) =>
                            setFoldOverrides((current) => ({
                                ...current,
                                ...Object.fromEntries(files.map((file) => [foldKey(file), isFolded])),
                            }))
                        }
                        onToggleReviewed={toggleReviewed}
                        onChangeSettings={changeSettings}
                    />
                )}

                {offer && offeredTicket && (
                    <TicketMoveDialog
                        // One dialog per offer: the next one starts fresh.
                        key={`${offer.identifier}-${offer.move}`}
                        ticket={offeredTicket}
                        move={offer.move}
                        onClose={() => setTicketOffers((current) => current.slice(1))}
                    />
                )}

                {isProjectOpen && (
                    <ProjectDialog
                        reviewId={reviewId}
                        projects={projects}
                        error={projectsQuery.error?.message ?? null}
                        onClose={() => setIsProjectOpen(false)}
                    />
                )}

                {isSendingNotes && (
                    <NotesDialog
                        reviewId={reviewId}
                        reviewTitle={snapshot.review.title}
                        chapters={messageChapters}
                        notes={orderedNotes}
                        onShowNote={walkTo}
                        onGoThrough={() => walkTo(orderedNotes[0])}
                        onClose={() => setIsSendingNotes(false)}
                    />
                )}

                <OpenThreads
                    notes={orderedNotes}
                    chapterNumbers={chapterNumbers}
                    isAboveBar={walk !== null && !isOverviewOpen}
                    onShowNote={showNote}
                    onSendNotes={openSendNotes}
                    changeState={changeState}
                    startBlocker={startBlocker}
                    onMakeChanges={() => setIsAskingForChanges(true)}
                />

                {isAskingForChanges && (
                    <ChangesDialog
                        reviewId={reviewId}
                        notes={actionableNotes(orderedNotes)}
                        chapterNumbers={chapterNumbers}
                        settings={settings}
                        hasEarlierChanges={changeState?.resultSha != null}
                        isPullRequest={isPullRequest}
                        onClose={() => setIsAskingForChanges(false)}
                    />
                )}

                {isPushOpen && (
                    <PushDialog
                        reviewId={reviewId}
                        isPullRequest={isPullRequest}
                        onClose={() => setIsPushOpen(false)}
                    />
                )}

                {guideRequest && (
                    <GuideDialog
                        snapshot={snapshot}
                        guideStates={guideStates}
                        initialSelection={guideRequest.selection}
                        settings={settings}
                        onWrite={(changeKeys, model, effort) => writeGuides({ reviewId, changeKeys, model, effort })}
                        onClose={() => setGuideRequest(null)}
                    />
                )}

                {screensRequest && hasScreensRecipe === false && (
                    <RecipeMissingDialog onClose={() => setScreensRequest(null)} />
                )}
                {screensRequest && hasScreensRecipe !== false && (
                    <ScreensDialog
                        snapshot={snapshot}
                        screensStates={screensStates}
                        initialSelection={screensRequest.selection}
                        settings={settings}
                        onStart={(changeKeys, model, effort) => takeScreens({ reviewId, changeKeys, model, effort })}
                        onClose={() => setScreensRequest(null)}
                    />
                )}
            </div>
        </NotesProvider>
    )
}
