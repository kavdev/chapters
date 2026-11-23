import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from "react"

import type { CommitSummary, FileChange, ReadyReviewSnapshot } from "../../shared/review"
import {
    commitProgress,
    fileReviewState,
    reviewProgress,
    type FileReviewState,
    type MarkIndex,
    type Progress,
} from "../../shared/reviewState"
import { shortRef } from "../format"
import { Chevron } from "../Chevron"
import { Keys } from "../Keys"
import { PathText } from "../PathText"

import styles from "./CommitRail.module.css"
import { splitPath } from "./fileRules"
import type { PinnedCommit } from "./pinnedCommit"
import { StateIcon } from "./StateIcon"

type CommitRailProps = {
    snapshot: ReadyReviewSnapshot
    markIndex: MarkIndex
    pinned: PinnedCommit
    /** False when the pinned change is no longer in the snapshot, so no row here stands for it. */
    isPinnedCurrent: boolean
    /** Rows whose file list was opened or closed by hand. A row not listed shows its files while it is open. */
    expansion: Record<string, boolean>
    onSetExpanded: (keys: string[], isExpanded: boolean) => void
    onPinCommit: (sha: string) => void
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

    // The open chapter is kept in sight. In a long review it is otherwise far out of the list after a key or a
    // reload. Only a change of chapter does this, so scrolling the list by hand is left alone.
    const list = useRef<HTMLOListElement>(null)
    const openSha = isPinnedCurrent ? pinned.commit.sha : null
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

    return (
        <nav className={styles.rail} aria-label="Chapters">
            <header className={styles.header}>
                <h1 className={styles.title} title={review.title}>
                    {review.title}
                </h1>
                <p className={styles.range}>
                    {shortRef(review.baseRef)} <span aria-label="from">←</span> {shortRef(review.headRef)}
                </p>
                <ProgressBar progress={reviewProgress(markIndex, snapshot)} />
                <div className={styles.headerActions}>
                    <button type="button" onClick={() => props.onSetExpanded(commitKeys, !areAllExpanded)}>
                        {areAllExpanded ? "Hide all files" : "Show all files"} <Keys>⇧C</Keys>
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
                {snapshot.commits.map((commit, position) => (
                    <li key={commit.sha} data-sha={commit.sha}>
                        <CommitRow
                            number={position + 1}
                            isTabStop={commit.sha === tabStopSha}
                            subject={commit.subject}
                            progress={commitProgress(markIndex, commit)}
                            isOpen={isCommitOpen(commit)}
                            isExpanded={isCommitExpanded(commit)}
                            onOpen={() => props.onPinCommit(commit.sha)}
                            onToggleExpanded={() => props.onSetExpanded([commit.changeKey], !isCommitExpanded(commit))}
                        />
                        {isCommitExpanded(commit) && (
                            <FileList
                                files={commit.files}
                                stateOf={(file) => fileReviewState(markIndex, file, commit.subject)}
                                onShow={(path) => props.onShowFile(commit.sha, path)}
                            />
                        )}
                    </li>
                ))}
            </ol>
        </nav>
    )
}

/** One commit in the rail: an arrow that shows or hides its files, and the row itself, which opens it. */
function CommitRow(props: {
    number: number
    subject: string
    progress: Progress
    isOpen: boolean
    isExpanded: boolean
    /** True for the one row of the list that Tab lands on. The others are reached from it with the arrows. */
    isTabStop: boolean
    onOpen: () => void
    onToggleExpanded: () => void
}) {
    const { progress } = props

    return (
        <div className={`${styles.row} ${props.isOpen ? styles.open : ""}`}>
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
                    {props.subject}
                    {progress.changed > 0 && (
                        <span className={styles.changedNote}>
                            {progress.changed} {progress.changed === 1 ? "file" : "files"} changed since you reviewed
                        </span>
                    )}
                </span>
                <span className={styles.count}>
                    <StateIcon progress={progress} /> {progress.reviewed}/{progress.total}
                </span>
            </button>
        </div>
    )
}

/** A row's files. */
function FileList(props: {
    files: FileChange[]
    stateOf: (file: FileChange) => FileReviewState
    onShow: (path: string) => void
}) {
    return (
        <ul className={styles.files}>
            {props.files.map((file) => {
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
                            <PathText path={directory} className={styles.fileDirectory} />
                        </button>
                    </li>
                )
            })}
        </ul>
    )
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
