import { DIFFS_TAG_NAME, parsePatchFiles, type FileDiffMetadata } from "@pierre/diffs"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import type { LineSide, Note } from "../../shared/note"
import type { ConversationEntry } from "../../shared/pullRequest"
import type { ReviewThread } from "../../shared/reviewThread"
import {
    shownGuideOf,
    type Callout,
    type FileChange,
    type GuideState,
    type ReadyReviewSnapshot,
    type Settings,
    type SettingsPatch,
} from "../../shared/review"
import type { FileReviewState, Progress } from "../../shared/reviewState"
import type { ScreensState } from "../../shared/screens"
import type { Ticket } from "../../shared/ticket"
import { trpc } from "../api"
import { ChevronDownIcon, ChevronUpIcon, EditorIcon, SearchIcon, SidebarIcon } from "../icons"
import { Markdown } from "../Markdown"
import { isTouchScreen, useIsPhone } from "../phone"
import { useShortcuts } from "../useShortcuts"

import styles from "./ChangePane.module.css"
import { ChapterPanel, ChapterStrip, ChapterTitle } from "./ChapterBar"
import { ChangesSinceDialog } from "./story/ChangesSinceDialog"
import { CommitMessage } from "./CommitMessage"
import type { FileGroup } from "./guides/fileGroups"
import { isGeneratedFile, isLargeDiff, isStoryFile, isTestFile } from "./fileRules"
import { FileSection } from "./FileSection"
import { FileStoryDialog } from "./story/FileStoryDialog"
import { GoToChapterDialog } from "./GoToChapterDialog"
import { GuidePanel } from "./guides/GuidePanel"
import { ScreensButton, ScreensPanel } from "./screens/ScreensPanel"
import { AddNoteButton } from "./notes/AddNoteButton"
import { CommitCommentCard } from "./notes/CommitCommentCard"
import { PostingCard } from "./notes/PostingCard"
import noteStyles from "./notes/Notes.module.css"
import { NotesAt } from "./notes/NotesAt"
import { NoteWalkBar, type NoteWalkControls } from "./notes/NoteWalkBar"
import {
    commentLines,
    firstLine,
    lineAcross,
    stepLine,
    isUnchangedOldSide,
    textOfLines,
    type LinePosition,
} from "./notes/lines"
import { isSamePlace, useNoteEditing, type ComposerMode, type NotePlace } from "./notes/useNoteEditing"
import { foldKey, toSelection, type PinnedCommit } from "./pinnedCommit"
import { SearchDialog } from "./SearchDialog"
import { SettingsMenu } from "./SettingsMenu"
import { useDiffOptions } from "./useDiffOptions"

type ChangePaneProps = {
    snapshot: ReadyReviewSnapshot
    /** The bar that says the review shows Claude's changes, while there are any. */
    changesBar: ReactNode
    pinned: PinnedCommit
    /** False when the pinned commit was rewritten or removed after it was opened. */
    isPinnedCurrent: boolean
    settings: Settings
    /** Each chapter's progress, for the strip that stands for the chapters on a phone. */
    chapterProgress: readonly Progress[]
    /** The whole review's progress. */
    reviewProgress: Progress
    foldOverrides: Record<string, boolean>
    /** A file the rail asked to bring into view. The counter makes a repeated request for one file count. */
    shownFile: { path: string; request: number } | null
    /** The pinned commit's files, arranged for display. */
    groups: FileGroup[]
    /** The pinned commit's guide, when it has one. */
    guideState: GuideState | undefined
    /** The pinned commit's screens, when they were asked for. */
    screensState: ScreensState | undefined
    /** The Linear tickets the pinned commit's message names. */
    tickets: readonly Ticket[]
    /** The reader's notes on the pinned commit. */
    notes: readonly Note[]
    /** The pull request's GitHub threads that belong in this commit. */
    threads: readonly ReviewThread[]
    /** The comments under the pull request that say they are on this commit, each with its own words. */
    commitComments: readonly { entry: ConversationEntry; words: string }[]
    /** Whether the review is of a pull request, which a comment on GitHub needs. */
    isPullRequest: boolean
    /** A note to bring into view. The counter makes a repeated request for one note count. */
    shownNote: { noteId: string; request: number } | null
    /** Called once the note is in view, or can't be found, so that it is not shown again on the next draw. */
    onNoteShown: () => void
    /** Going through the review's notes one by one, with a bar along the foot of the pane while it lasts. */
    noteWalk: NoteWalkControls
    /** Opens the dialog that sends notes to an agent. */
    onSendNotes: () => void
    /** Opens the view of the tickets' Linear project. Missing when the review's tickets are in no project. */
    onShowProject: (() => void) | undefined
    stateOfFile: (file: FileChange) => FileReviewState
    /** The commit a changed file was in when it was last marked as reviewed, or null. */
    reviewedShaOf: (file: FileChange) => string | null
    /** The path of the file the keyboard acts on, or null for the first file. */
    currentPath: string | null
    onSetCurrentPath: (path: string | null) => void
    /** Shows the pull request overview in place of the commit. Missing when the review is not of a pull request. */
    onOpenOverview: (() => void) | undefined
    onAskForGuide: () => void
    /** Opens the dialog that starts taking the pinned commit's screens. */
    onAskForScreens: () => void
    /** Stops the pinned commit's screens while they are being taken. */
    onCancelScreens: () => void
    onUpdate: () => void
    onPinCommit: (sha: string) => void
    /** Opens the nearest chapter after (1) or before (-1) the open one that still has a file to review. */
    onPinUnreviewed: (step: 1 | -1) => void
    onSetFold: (file: FileChange, isFolded: boolean) => void
    onSetAllFolds: (files: FileChange[], isFolded: boolean) => void
    onToggleReviewed: (file: FileChange) => void
    /** Shows or hides the open commit's files in the rail. */
    onToggleRailFiles: () => void
    /** Shows every chapter's files in the rail, or hides them all when they are all shown. */
    onToggleAllRailFiles: () => void
    onChangeSettings: (changes: SettingsPatch) => void
}

/** How long a note that was asked for is looked for before giving up: its diff may take a while to load. */
const FIND_NOTE_FOR_MILLISECONDS = 6_000

/** The ring a note is lit with for a moment when it is brought into view. */
const NOTE_FLASH: Keyframe[] = [
    { boxShadow: "0 0 0 2px var(--accent)" },
    { boxShadow: "0 0 0 2px var(--accent)", offset: 0.6 },
    { boxShadow: "0 0 0 2px transparent" },
]

/** Why a file starts folded, other than being reviewed. Null when it starts open. */
function defaultFoldReason(file: FileChange, settings: Settings): string | null {
    if (settings.foldGenerated && isGeneratedFile(file.path)) {
        return "Generated"
    }
    if (settings.foldStories && isStoryFile(file.path)) {
        return "Story"
    }
    if (settings.foldTests && isTestFile(file.path)) {
        return "Test"
    }
    if (isLargeDiff(file)) {
        return "Large diff"
    }

    return null
}

/** The commits before and after the pinned one in the latest snapshot. Both are missing once it was rewritten. */
function neighborsOf(snapshot: ReadyReviewSnapshot, pinned: PinnedCommit) {
    const position = snapshot.commits.findIndex((commit) => commit.sha === pinned.commit.sha)

    return {
        previous: position > 0 ? snapshot.commits[position - 1] : undefined,
        next: position >= 0 ? snapshot.commits[position + 1] : undefined,
    }
}

/**
 * The right column: the open commit's message and guide, then each of its files with its diff.
 *
 * One file is the current one, marked by a bar at its left. The keyboard acts on it: the up and down arrows move
 * it, the space bar folds it, `r` marks it reviewed and `s` opens its story. `j` and `k` go to the next and
 * previous commit.
 */
export function ChangePane(props: ChangePaneProps) {
    const { snapshot, pinned, settings } = props
    const reviewId = snapshot.review.id
    const selection = useMemo(() => toSelection(pinned), [pinned])
    const files = props.groups.flatMap((group) => group.files)
    const scroller = useRef<HTMLDivElement>(null)
    const { previous, next } = neighborsOf(snapshot, pinned)

    // A commit's patch never changes, so it is fetched once and kept.
    const patchQuery = useQuery(trpc.reviews.patch.queryOptions({ reviewId, selection }, { staleTime: Infinity }))

    const diffsByPath = useMemo(() => {
        const byPath = new Map<string, FileDiffMetadata>()
        for (const parsedPatch of parsePatchFiles(patchQuery.data?.patch ?? "")) {
            for (const fileDiff of parsedPatch.files) {
                byPath.set(fileDiff.name, fileDiff)
            }
        }

        return byPath
    }, [patchQuery.data])

    const diffOptions = useDiffOptions(reviewId, selection, {
        diffStyle: settings.diffStyle,
        wrapLines: settings.wrapLines,
    })

    // How many commits of the review change each path. A file changed by more than one offers its story.
    const commitCountByPath = useMemo(() => {
        const counts = new Map<string, number>()
        for (const commit of snapshot.commits) {
            for (const file of commit.files) {
                counts.set(file.path, (counts.get(file.path) ?? 0) + 1)
            }
        }

        return counts
    }, [snapshot.commits])
    const hasStory = (file: FileChange): boolean => (commitCountByPath.get(file.path) ?? 1) > 1

    const editing = useNoteEditing(
        reviewId,
        { changeKey: pinned.commit.changeKey, subject: pinned.commit.subject, sha: pinned.commit.sha },
        props.isPullRequest,
    )
    // Where GitHub takes a comment in each file of this commit. It only depends on the commit, so it is read once.
    const commentableQuery = useQuery(
        trpc.threads.commentable.queryOptions(
            { reviewId, sha: pinned.commit.sha },
            { enabled: props.isPullRequest, staleTime: Infinity },
        ),
    )
    const commitNotes = props.notes.filter((note) => note.path === null)
    const hasNewCommitNote =
        editing.composer !== null && !editing.composer.editing && editing.composer.place.path === null
    /** The comments on the commit as a whole that are on their way to GitHub, or that it refused. */
    const postingOnCommit = editing.posting.filter((entry) => entry.place.path === null)

    const isPhone = useIsPhone()
    /** Whether the open chapter's message and guide are dropped down under the toolbar, on a phone. */
    const [isChapterOpen, setIsChapterOpen] = useState(false)

    const [storyPath, setStoryPath] = useState<string | null>(null)
    const [isSearchOpen, setIsSearchOpen] = useState(false)
    const openInEditor = useMutation(trpc.reviews.openInEditor.mutationOptions())

    const callouts: Callout[] = shownGuideOf(props.guideState)?.guide.callouts ?? []
    // Once screens were asked for, their band has the buttons that take them again, so the guide's are left out.
    const hasScreens = props.screensState !== undefined
    // A guide shown or being written fills the guide's foot, so the screens button moves to the screens' band.
    const hasGuide = props.guideState?.status === "running" || shownGuideOf(props.guideState) !== null
    const fileCallouts = callouts.filter((callout) => callout.path !== null)

    const visibleFiles = files.filter((file) => !(settings.hideReviewed && props.stateOfFile(file) === "reviewed"))
    const isFolded = (file: FileChange): boolean =>
        props.foldOverrides[foldKey(file)] ??
        (props.stateOfFile(file) === "reviewed" || defaultFoldReason(file, settings) !== null)
    const areAllFolded = visibleFiles.length > 0 && visibleFiles.every(isFolded)

    /** The file the keyboard acts on. Until one is picked, that is the first file. */
    const currentFile = visibleFiles.find((file) => file.path === props.currentPath) ?? visibleFiles[0]
    const setCurrentPath = props.onSetCurrentPath
    /** A file to bring into view again once the diffs above it are drawn and have pushed it down. */
    const pendingScroll = useRef<string | null>(null)
    const [isGoToOpen, setIsGoToOpen] = useState(false)
    /**
     * The file whose changes are on screen, with the commit it is compared with: the one it was reviewed in, or
     * the one the branch has in this chapter's place while Claude's changes to it are not pushed.
     */
    const [changesSince, setChangesSince] = useState<{
        path: string
        earlierSha: string
        comparedWith: "reviewed" | "branch"
    } | null>(null)

    function showChangesSince(file: FileChange): void {
        const reviewedSha = props.reviewedShaOf(file)
        if (reviewedSha && props.stateOfFile(file) === "changed") {
            setChangesSince({ path: file.path, earlierSha: reviewedSha, comparedWith: "reviewed" })
        }
    }

    // What Claude's changes did to this chapter, while they are not pushed. In a chapter Claude rewrote, each
    // file that is not as the branch has it can be compared with the branch's.
    const unpushed = props.isPinnedCurrent ? snapshot.unpushed?.chapters[pinned.commit.changeKey] : undefined
    const branchShaOf = (file: FileChange): string | null =>
        unpushed?.kind === "rewritten" && unpushed.paths.includes(file.path) ? unpushed.earlierSha : null

    function scrollToFile(path: string, block: ScrollLogicalPosition): void {
        const selector = `[data-file-path="${CSS.escape(path)}"]`
        scroller.current?.querySelector(selector)?.scrollIntoView({ block })
    }

    function moveCurrentFile(direction: 1 | -1): void {
        const position = currentFile ? visibleFiles.indexOf(currentFile) : -1
        const target = visibleFiles[Math.min(visibleFiles.length - 1, Math.max(0, position + direction))]
        if (target) {
            setCurrentPath(target.path)
            scrollToFile(target.path, "start")
        }
    }

    // A newly opened commit starts at its top with its first file current. When the same change also asks for a
    // file, as a click in the rail or a reload does, the effect below runs next and wins.
    useEffect(() => {
        setCurrentPath(null)
        setIsChapterOpen(false)
        pendingScroll.current = null
        scroller.current?.scrollTo({ top: 0 })
    }, [pinned, setCurrentPath])

    useEffect(() => {
        if (props.shownFile) {
            setCurrentPath(props.shownFile.path)
            scrollToFile(props.shownFile.path, "start")
            pendingScroll.current = props.shownFile.path
        }
    }, [props.shownFile, setCurrentPath])

    useEffect(() => {
        if (patchQuery.data && pendingScroll.current) {
            scrollToFile(pendingScroll.current, "start")
            pendingScroll.current = null
        }
    }, [patchQuery.data])

    // A note asked for is scrolled to once it is drawn. Its diff may still be loading, or drawing the diffs above
    // it, so it is looked for until it is there and has stopped moving. It is lit for a moment when found.
    const noteShown = useRef(props.onNoteShown)
    noteShown.current = props.onNoteShown
    useEffect(() => {
        const noteId = props.shownNote?.noteId
        if (!noteId) {
            return
        }

        const startedAt = Date.now()
        let settledTop: number | null = null
        const timer = window.setInterval(() => {
            const card = scroller.current?.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(noteId)}"]`)
            // In view and where the last look left it: nothing above it is still growing.
            const hasSettled = card !== null && card !== undefined && card.getBoundingClientRect().top === settledTop
            if (hasSettled) {
                card.animate(NOTE_FLASH, { duration: 1400, easing: "ease-out" })
            }
            if (hasSettled || Date.now() - startedAt > FIND_NOTE_FOR_MILLISECONDS) {
                window.clearInterval(timer)
                noteShown.current()

                return
            }

            card?.scrollIntoView({ block: "center" })
            settledTop = card?.getBoundingClientRect().top ?? null
        }, 120)

        return () => window.clearInterval(timer)
    }, [props.shownNote])

    function startFileNote(file: FileChange, mode: ComposerMode): void {
        // A folded file would hide the note being written on it.
        props.onSetFold(file, false)
        editing.start({ path: file.path, lines: null }, mode)
    }

    /** A line of a file as a place for a note, with its text as the diff has it. */
    function placeOf(path: string, position: LinePosition): NotePlace {
        const diff = diffsByPath.get(path)
        const text = diff ? (textOfLines(diff, position.side, position.line, position.line) ?? "") : ""
        const range = { side: position.side, start: position.line, end: position.line }
        // A line of the left column is one the commit removes, or an unchanged one under its old number.
        const isUnchanged = (diff && isUnchangedOldSide(diff, range)) || undefined

        return { path, lines: { ...range, text, isUnchanged } }
    }

    /**
     * Whether a file's diff has a line on screen. Unchanged lines far from a change are folded away until the
     * reader unfolds them, and only the diff library knows which are: so this asks what it has drawn.
     */
    function isShown(path: string, position: LinePosition): boolean {
        const file = `[data-file-path="${CSS.escape(path)}"] ${DIFFS_TAG_NAME}`
        const drawn = scroller.current?.querySelector(file)?.shadowRoot
        if (!drawn) {
            return true
        }

        // In two columns a row is in its column. In one, a removed line is known by its kind.
        return [...drawn.querySelectorAll(`[data-line="${position.line}"]`)].some((row) => {
            const isOldSide =
                row.closest("[data-deletions]") !== null || row.getAttribute("data-line-type") === "change-deletion"

            return isOldSide === (position.side === "deletions")
        })
    }

    /** Picks a line and brings it into view. The diff lights it a moment later, which is when it can be found. */
    function pick(line: NotePlace): void {
        editing.pick(line)
        window.setTimeout(() => {
            const file = `[data-file-path="${CSS.escape(line.path ?? "")}"] ${DIFFS_TAG_NAME}`
            const lit = scroller.current?.querySelector(file)?.shadowRoot?.querySelector("[data-selected-line]")
            lit?.scrollIntoView({ block: "nearest" })
        }, 80)
    }

    /**
     * X picks a line, for the keys that start a note or a question to act on, and for the arrows to move:
     *
     * - With the pointer on a line, that line. On the line already picked, it lets go of it.
     * - Otherwise, with a line picked, it lets go of it.
     * - Otherwise the first line of the current file.
     */
    function pickLine(): void {
        const hovered = editing.hoveredLine()
        if (hovered?.path && visibleFiles.some((file) => file.path === hovered.path)) {
            editing.pick(isSamePlace(hovered, editing.selection) ? null : hovered)
            setCurrentPath(hovered.path)

            return
        }
        if (editing.selection) {
            editing.pick(null)

            return
        }

        const diff = currentFile && diffsByPath.get(currentFile.path)
        const first =
            currentFile && diff
                ? firstLine(diff, settings.diffStyle === "split", (line) => isShown(currentFile.path, line))
                : null
        if (currentFile && first) {
            // A folded file would hide the line.
            props.onSetFold(currentFile, false)
            pick(placeOf(currentFile.path, first))
        }
    }

    /** The picked line as the keyboard moves it, with the diff it is in. Null when no line of a diff is picked. */
    function pickedLine(): { path: string; diff: FileDiffMetadata; position: LinePosition } | null {
        const { path, lines } = editing.selection ?? { path: null, lines: null }
        const diff = path ? diffsByPath.get(path) : undefined

        return path && lines && diff ? { path, diff, position: { side: lines.side, line: lines.start } } : null
    }

    function movePickedLine(direction: 1 | -1): void {
        const picked = pickedLine()
        if (picked) {
            const isSplit = settings.diffStyle === "split"
            const next = stepLine(picked.diff, isSplit, picked.position, direction, (line) =>
                isShown(picked.path, line),
            )
            pick(placeOf(picked.path, next))
        }
    }

    /** In two columns, moves the picked line to the other column of its row, when the row has a line there. */
    function crossPickedLine(side: LineSide): void {
        const picked = pickedLine()
        const across = picked && settings.diffStyle === "split" ? lineAcross(picked.diff, picked.position, side) : null
        if (picked && across) {
            pick(placeOf(picked.path, across))
        }
    }

    /** Starts a note or a question on the line that is picked, or on the current file when none is. */
    function startNote(mode: ComposerMode): void {
        const picked = editing.selection
        const diff = picked?.path ? diffsByPath.get(picked.path) : undefined
        if (picked?.path && picked.lines && diff && mode === "github") {
            // GitHub has no place for a comment on some lines. The box then opens to say so.
            const taken = commentLines(diff, commentableQuery.data?.[picked.path], picked.lines)
            if ("reason" in taken) {
                editing.start(picked, mode, taken.reason)
            } else {
                editing.start(placeOf(picked.path, { side: taken.side, line: taken.end }), mode)
            }
        } else if (picked) {
            editing.start(picked, mode)
        } else if (currentFile) {
            startFileNote(currentFile, mode)
        }
    }

    function startCommitNote(mode: ComposerMode): void {
        editing.start({ path: null, lines: null }, mode)
        scroller.current?.scrollTo({ top: 0 })
    }

    function goToChapter(number: number): void {
        const commit = snapshot.commits[number - 1]
        if (commit) {
            props.onPinCommit(commit.sha)
        }
    }

    // The keys 1 to 9 open those chapters.
    const chapterKeys = Object.fromEntries(
        Array.from({ length: 9 }, (_unused, index) => [String(index + 1), () => goToChapter(index + 1)]),
    )

    useShortcuts({
        j: () => next && props.onPinCommit(next.sha),
        k: () => previous && props.onPinCommit(previous.sha),
        J: () => props.onPinUnreviewed(1),
        K: () => props.onPinUnreviewed(-1),
        // With a line picked the arrows move over the lines of its file. Otherwise they move over the files.
        ArrowDown: () => (editing.selection ? movePickedLine(1) : moveCurrentFile(1)),
        ArrowUp: () => (editing.selection ? movePickedLine(-1) : moveCurrentFile(-1)),
        ArrowLeft: () => crossPickedLine("deletions"),
        ArrowRight: () => crossPickedLine("additions"),
        " ": () => currentFile && props.onSetFold(currentFile, !isFolded(currentFile)),
        r: () => {
            if (!currentFile) {
                return
            }

            const wasReviewed = props.stateOfFile(currentFile) === "reviewed"
            props.onToggleReviewed(currentFile)
            // Marking a file reviewed folds it, so the next file is the one to read.
            if (!wasReviewed) {
                moveCurrentFile(1)
            }
        },
        s: () => currentFile && hasStory(currentFile) && setStoryPath(currentFile.path),
        d: () => currentFile && showChangesSince(currentFile),
        f: () => props.onSetAllFolds(visibleFiles, !areAllFolded),
        u: () => props.onChangeSettings({ diffStyle: settings.diffStyle === "split" ? "unified" : "split" }),
        // Opening the editor checks the commit out, which is more than a slip of a finger should start: it takes
        // Shift.
        E: () => !openInEditor.isPending && openInEditor.mutate({ reviewId, sha: pinned.commit.sha }),
        c: props.onToggleRailFiles,
        C: props.onToggleAllRailFiles,
        "[": () => props.onChangeSettings({ showRail: !settings.showRail }),
        "/": () => setIsSearchOpen(true),
        g: props.onAskForGuide,
        // Taking screens starts the app twice, which is more than a slip of a finger should start: it takes Shift.
        S: () => props.screensState?.status !== "running" && props.onAskForScreens(),
        o: () => props.onOpenOverview?.(),
        x: pickLine,
        // Escape outside a box closes the chapter's panel, or else the box that is open, after a question when
        // words are in it. With none open it lets go of the picked line, and with no line picked it stops going
        // through the notes.
        Escape: () => {
            if (isChapterOpen) {
                setIsChapterOpen(false)
            } else if (editing.composer) {
                editing.dismiss()
            } else if (editing.selection) {
                editing.pick(null)
            } else {
                props.noteWalk.onStop()
            }
        },
        m: () => startNote("note"),
        "Control+m": () => startNote("ask"),
        "Control+Shift+m": () => startCommitNote("ask"),
        "Alt+m": () => startNote("github"),
        "Alt+Shift+m": () => startCommitNote("github"),
        t: props.onSendNotes,
        T: props.noteWalk.onStart,
        l: () => props.onShowProject?.(),
        M: () => startCommitNote("note"),
        n: () => setIsGoToOpen(true),
        ...chapterKeys,
        // The keys that step through the notes do nothing until the bar is open, so a slip can't jump the page.
        ...(props.noteWalk.walk && {
            ".": () => props.noteWalk.onStep(1),
            ",": () => props.noteWalk.onStep(-1),
        }),
    })

    // A phone's toolbar has room for little beside the chapter: what else the toolbar holds is in its menu. VS Code
    // opens on the machine Chapters runs on, so it is offered to a narrow window there, and not to a phone.
    const phoneActions = [
        { label: "Note on this commit", onSelect: () => startCommitNote("note") },
        { label: "Ask Claude about this commit", tone: "ask" as const, onSelect: () => startCommitNote("ask") },
        ...(props.isPullRequest
            ? [
                  {
                      label: "Comment on this commit on GitHub",
                      tone: "github" as const,
                      onSelect: () => startCommitNote("github"),
                  },
              ]
            : []),
        {
            label: areAllFolded ? "Unfold every file" : "Fold every file",
            onSelect: () => props.onSetAllFolds(visibleFiles, !areAllFolded),
        },
        ...(isTouchScreen()
            ? []
            : [
                  {
                      label: "Open in VS Code",
                      onSelect: () =>
                          !openInEditor.isPending && openInEditor.mutate({ reviewId, sha: pinned.commit.sha }),
                  },
              ]),
    ]

    return (
        // Where the diffs wrap their lines, code set off in a note under them wraps too: see `GitHubMarkdown`.
        <main className={styles.pane} data-wraps-lines={settings.wrapLines ? "" : undefined}>
            <div className={styles.top}>
                <div className={styles.toolbar}>
                    <button
                        type="button"
                        className={styles.iconButton}
                        aria-pressed={settings.showRail}
                        aria-label={settings.showRail ? "Hide the chapter list" : "Show the chapter list"}
                        title={`${settings.showRail ? "Hide" : "Show"} the chapter list ([)`}
                        onClick={() => props.onChangeSettings({ showRail: !settings.showRail })}
                    >
                        <SidebarIcon />
                    </button>
                    <span className={styles.position}>
                        {isPhone ? (
                            <ChapterTitle
                                number={pinned.position + 1}
                                count={snapshot.commits.length}
                                progress={
                                    props.chapterProgress[pinned.position] ?? { reviewed: 0, changed: 0, total: 0 }
                                }
                                isOpen={isChapterOpen}
                                onToggle={() => setIsChapterOpen(!isChapterOpen)}
                            />
                        ) : (
                            <span className={styles.positionText}>
                                Commit {pinned.position + 1} of {snapshot.commits.length}
                            </span>
                        )}
                        <span className={styles.steps}>
                            <button
                                type="button"
                                className={styles.iconButton}
                                disabled={!previous}
                                title={previous ? `Previous (K): ${previous.subject}` : "This is the first commit"}
                                aria-label="Previous commit"
                                onClick={() => previous && props.onPinCommit(previous.sha)}
                            >
                                <ChevronUpIcon />
                            </button>
                            <button
                                type="button"
                                className={styles.iconButton}
                                disabled={!next}
                                title={next ? `Next (J): ${next.subject}` : "This is the last commit"}
                                aria-label="Next commit"
                                onClick={() => next && props.onPinCommit(next.sha)}
                            >
                                <ChevronDownIcon />
                            </button>
                        </span>
                    </span>
                    <span className={styles.spacer} />
                    {!isPhone && (
                        <AddNoteButton
                            subject="this commit"
                            shortcut="Shift+M"
                            isInToolbar
                            takesComment={props.isPullRequest}
                            onAdd={startCommitNote}
                        />
                    )}
                    <button
                        type="button"
                        className={styles.iconButton}
                        aria-label="Search the code at this commit"
                        title="Search the code at this commit (/)"
                        onClick={() => setIsSearchOpen(true)}
                    >
                        <SearchIcon />
                    </button>
                    {/* In the phone layout it is in the menu. */}
                    {!isPhone && (
                        <button
                            type="button"
                            className={styles.iconButton}
                            disabled={openInEditor.isPending}
                            aria-label="Open this commit in VS Code"
                            title="Open the repository at this commit in VS Code (Shift+E)"
                            onClick={() => openInEditor.mutate({ reviewId, sha: pinned.commit.sha })}
                        >
                            <EditorIcon />
                        </button>
                    )}
                    {!isPhone && (
                        <button
                            type="button"
                            className={styles.toolbarButton}
                            onClick={() => props.onSetAllFolds(visibleFiles, !areAllFolded)}
                        >
                            {areAllFolded ? "Unfold all" : "Fold all"} <kbd>F</kbd>
                        </button>
                    )}
                    <SettingsMenu
                        settings={settings}
                        onChange={props.onChangeSettings}
                        phoneActions={isPhone ? phoneActions : undefined}
                    />
                </div>
                {isPhone && (
                    <ChapterStrip
                        chapters={props.chapterProgress}
                        openIndex={pinned.position}
                        review={props.reviewProgress}
                    />
                )}
                {isPhone && isChapterOpen && (
                    <ChapterPanel
                        commit={pinned.commit}
                        tickets={props.tickets}
                        guideState={props.guideState}
                        chapters={props.chapterProgress}
                        review={props.reviewProgress}
                        onAskForGuide={props.onAskForGuide}
                        onClose={() => setIsChapterOpen(false)}
                    />
                )}
            </div>

            {props.changesBar}
            {!props.isPinnedCurrent && (
                <div className={styles.updateBar} role="status">
                    <span>This commit was rewritten after you opened it. You are reading the earlier version.</span>
                    <button type="button" onClick={props.onUpdate}>
                        Update
                    </button>
                </div>
            )}
            {openInEditor.isPending && (
                <div className={styles.notice} role="status">
                    Checking this commit out and opening it in VS Code…
                </div>
            )}
            {openInEditor.isError && (
                <div className={`${styles.notice} ${styles.noticeError}`} role="alert">
                    Could not open VS Code. {openInEditor.error.message}
                </div>
            )}

            <div className={styles.scroller} ref={scroller}>
                {/*
                 * The commit's own header: its message, and its guide as the foot. It spans the pane under the
                 * toolbar, so it reads as the top of the pane and the files as what the pane holds.
                 */}
                <div className={styles.commitHeader}>
                    <CommitMessage commit={pinned.commit} tickets={props.tickets} />
                    <GuidePanel
                        guideState={props.guideState}
                        onAskForGuide={props.onAskForGuide}
                        screensButton={
                            hasScreens || hasGuide ? null : <ScreensButton onClick={props.onAskForScreens} />
                        }
                    />
                    <ScreensPanel
                        commit={pinned.commit}
                        screensState={props.screensState}
                        isAskedHere={hasGuide}
                        onAsk={props.onAskForScreens}
                        onCancel={props.onCancelScreens}
                    />
                </div>
                {(commitNotes.length > 0 ||
                    hasNewCommitNote ||
                    props.commitComments.length > 0 ||
                    postingOnCommit.length > 0) && (
                    <div className={noteStyles.commitNotes}>
                        {props.commitComments.map(({ entry, words }) => (
                            <CommitCommentCard key={entry.url ?? entry.createdAt} entry={entry} words={words} />
                        ))}
                        {postingOnCommit.map((entry) => (
                            <PostingCard key={entry.key} entry={entry} editing={editing} />
                        ))}
                        <NotesAt
                            entries={commitNotes.map((note) => ({ note }))}
                            hasNewNote={hasNewCommitNote}
                            fileName={null}
                            editing={editing}
                        />
                    </div>
                )}

                {patchQuery.isError && (
                    <p className={styles.error}>Could not load this diff. {patchQuery.error.message}</p>
                )}
                {files.length === 0 && <p className={styles.empty}>This commit touches no files.</p>}
                {files.length > 0 && visibleFiles.length === 0 && (
                    <p className={styles.empty}>Every file here is reviewed, and reviewed files are hidden.</p>
                )}

                {props.groups.map((group) => {
                    const shown = group.files.filter((file) => visibleFiles.includes(file))
                    if (shown.length === 0) {
                        return null
                    }

                    // A guide's groups are numbered in the order it wants them read.
                    const number = props.groups.filter((each) => each.title).indexOf(group) + 1

                    const reviewed = group.files.filter((file) => props.stateOfFile(file) === "reviewed").length

                    return (
                        <section key={group.title ?? ""} className={styles.group}>
                            {group.title && (
                                <header className={styles.groupHeader}>
                                    <h3 className={styles.groupTitle}>
                                        <span className={styles.groupNumber}>{number}</span>
                                        {group.title}
                                        {group.attention === "close" && (
                                            <span className={styles.lookClosely}>Look closely</span>
                                        )}
                                        {group.attention === "skim" && <span className={styles.skim}>Skim</span>}
                                        <span className={styles.groupCount}>
                                            {reviewed}/{group.files.length} reviewed
                                        </span>
                                    </h3>
                                    {group.description && (
                                        <Markdown text={group.description} className={styles.groupDescription} />
                                    )}
                                </header>
                            )}
                            {shown.map((file) => (
                                <FileSection
                                    key={foldKey(file)}
                                    file={file}
                                    diff={diffsByPath.get(file.path)}
                                    diffOptions={diffOptions}
                                    state={props.stateOfFile(file)}
                                    callouts={fileCallouts.filter((callout) => callout.path === file.path)}
                                    notes={props.notes.filter((note) => note.path === file.path)}
                                    threads={props.threads.filter((thread) => thread.path === file.path)}
                                    commentable={commentableQuery.data?.[file.path]}
                                    isPullRequest={props.isPullRequest}
                                    editing={editing}
                                    isCurrent={file === currentFile}
                                    isFolded={isFolded(file)}
                                    foldReason={defaultFoldReason(file, settings)}
                                    isPatchLoading={patchQuery.isPending}
                                    storyChapters={commitCountByPath.get(file.path) ?? 1}
                                    onMakeCurrent={() => setCurrentPath(file.path)}
                                    onShowStory={() => setStoryPath(file.path)}
                                    onShowChanges={
                                        props.reviewedShaOf(file) ? () => showChangesSince(file) : undefined
                                    }
                                    onShowClaudeChanges={
                                        branchShaOf(file)
                                            ? () =>
                                                  setChangesSince({
                                                      path: file.path,
                                                      earlierSha: branchShaOf(file) ?? "",
                                                      comparedWith: "branch",
                                                  })
                                            : undefined
                                    }
                                    onToggleFold={() => props.onSetFold(file, !isFolded(file))}
                                    onToggleReviewed={() => props.onToggleReviewed(file)}
                                    onAddNote={(mode) => startFileNote(file, mode)}
                                />
                            ))}
                        </section>
                    )
                })}

                <footer className={styles.neighbors}>
                    {previous ? (
                        <button type="button" onClick={() => props.onPinCommit(previous.sha)}>
                            <span className={styles.neighborLabel}>
                                ← Previous commit <kbd>K</kbd>
                            </span>
                            <span className={styles.neighborSubject}>{previous.subject}</span>
                        </button>
                    ) : (
                        <span />
                    )}
                    {next && (
                        <button type="button" className={styles.next} onClick={() => props.onPinCommit(next.sha)}>
                            <span className={styles.neighborLabel}>
                                Next commit <kbd>J</kbd> →
                            </span>
                            <span className={styles.neighborSubject}>{next.subject}</span>
                        </button>
                    )}
                </footer>
            </div>

            {props.noteWalk.walk && (
                <NoteWalkBar
                    walk={props.noteWalk.walk}
                    onStep={props.noteWalk.onStep}
                    onShowAgain={props.noteWalk.onShowAgain}
                    onDelete={props.noteWalk.onDelete}
                    onStop={props.noteWalk.onStop}
                />
            )}

            {isSearchOpen && (
                <SearchDialog
                    reviewId={reviewId}
                    commit={pinned.commit}
                    number={pinned.position + 1}
                    wrapLines={settings.wrapLines}
                    onClose={() => setIsSearchOpen(false)}
                />
            )}

            {storyPath && (
                <FileStoryDialog
                    snapshot={snapshot}
                    path={storyPath}
                    startAtSha={pinned.commit.sha}
                    diffStyle={settings.diffStyle}
                    wrapLines={settings.wrapLines}
                    onClose={() => setStoryPath(null)}
                />
            )}

            {changesSince && (
                <ChangesSinceDialog
                    reviewId={reviewId}
                    path={changesSince.path}
                    earlierSha={changesSince.earlierSha}
                    comparedWith={changesSince.comparedWith}
                    currentSha={pinned.commit.sha}
                    diffStyle={settings.diffStyle}
                    wrapLines={settings.wrapLines}
                    onClose={() => setChangesSince(null)}
                />
            )}

            {isGoToOpen && (
                <GoToChapterDialog
                    chapterCount={snapshot.commits.length}
                    onGo={goToChapter}
                    onClose={() => setIsGoToOpen(false)}
                />
            )}
        </main>
    )
}
