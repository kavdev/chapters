import { File, type FileOptions } from "@pierre/diffs/react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import type { CommitSummary } from "../../shared/review"
import { trpc } from "../api"
import { Chevron } from "../Chevron"
import { Dialog, DialogHeader } from "../Dialog"
import { DIFF_THEMES } from "../diffTheme"
import { shortSha } from "../format"
import { CloseIcon } from "../icons"
import { PathText } from "../PathText"

import { splitPath } from "./fileRules"
import styles from "./SearchDialog.module.css"

/** How long typing has to pause before the search runs. */
const SEARCH_AFTER_MILLISECONDS = 200
/** The viewer's text is drawn a moment after it is given its file, so finding a line is tried a few times. */
const SCROLL_ATTEMPTS = 40

type SearchDialogProps = {
    reviewId: string
    commit: CommitSummary
    /** The commit's place in the review, counted from one. */
    number: number
    wrapLines: boolean
    onClose: () => void
}

/** One row of the results: a file, or a line in a file. */
type Hit = { path: string; line: number | null; text: string | null }

/**
 * Search of the repository as it was at the open commit: every file, not only the ones the commit changed. It
 * finds files by name and lines by content, and shows the file you pick on the right, at the line you picked.
 * It is for the moments a review needs to look up related code without leaving the page.
 */
export function SearchDialog(props: SearchDialogProps) {
    const { reviewId, commit } = props
    const dialog = useRef<HTMLDialogElement>(null)
    const viewer = useRef<HTMLDivElement>(null)
    const field = useRef<HTMLInputElement>(null)
    const results = useRef<HTMLDivElement>(null)
    const [text, setText] = useState("")
    const [query, setQuery] = useState("")
    const [selected, setSelected] = useState<Hit | null>(null)
    // File name matches are the smaller half of most searches, so they start folded away under their count.
    const [areFilesOpen, setAreFilesOpen] = useState(false)
    const [isCodeOpen, setIsCodeOpen] = useState(true)

    useEffect(() => {
        const timer = window.setTimeout(() => setQuery(text.trim()), SEARCH_AFTER_MILLISECONDS)

        return () => window.clearTimeout(timer)
    }, [text])

    // An emptied search box starts over: the file left open from the last search goes too.
    useEffect(() => {
        if (text.trim() === "") {
            setSelected(null)
        }
    }, [text])

    const searchQuery = useQuery(
        trpc.reviews.search.queryOptions(
            { reviewId, sha: commit.sha, query },
            // A commit never changes, so a search of it is kept. The previous results stay up while typing.
            { enabled: query.length > 0, staleTime: Infinity, placeholderData: keepPreviousData },
        ),
    )
    const result = query.length > 0 ? searchQuery.data : undefined

    const fileHits = useMemo(
        (): Hit[] => (result?.files ?? []).map((path) => ({ path, line: null, text: null })),
        [result],
    )
    const lineHits = useMemo(
        (): Hit[] =>
            (result?.matches ?? []).map((match) => ({ path: match.path, line: match.line, text: match.text })),
        [result],
    )
    /** The rows the arrow keys move through: only those in sections that are open. */
    const reachableHits = [...(areFilesOpen ? fileHits : []), ...(isCodeOpen ? lineHits : [])]

    const fileQuery = useQuery(
        trpc.reviews.fileAt.queryOptions(
            { reviewId, sha: commit.sha, path: selected?.path ?? "" },
            { enabled: selected !== null, staleTime: Infinity },
        ),
    )
    const contents = selected ? fileQuery.data?.contents : undefined

    const fileOptions = useMemo(
        (): FileOptions<undefined, undefined> => ({
            theme: DIFF_THEMES,
            themeType: "system",
            overflow: props.wrapLines ? "wrap" : "scroll",
            disableFileHeader: true,
        }),
        [props.wrapLines],
    )

    // Bring the picked line into view once the viewer has drawn it. The viewer draws inside a shadow root.
    useEffect(() => {
        const line = selected?.line
        if (!line || contents === undefined) {
            return
        }

        let attempts = 0
        let frame = 0
        const findLine = (): void => {
            const row = viewer.current
                ?.querySelector("diffs-container")
                ?.shadowRoot?.querySelector(`[data-line="${line}"]`)
            if (row) {
                row.scrollIntoView({ block: "center" })
            } else if (attempts < SCROLL_ATTEMPTS) {
                attempts += 1
                frame = window.requestAnimationFrame(findLine)
            }
        }
        findLine()

        return () => window.cancelAnimationFrame(frame)
    }, [selected, contents])

    function moveSelection(direction: 1 | -1): void {
        const current = selected ? reachableHits.indexOf(selected) : -1
        const next = reachableHits[Math.min(reachableHits.length - 1, Math.max(0, current + direction))]
        if (next) {
            setSelected(next)
        }
    }

    // A result picked with the arrows is kept in sight: the list is longer than the dialog is high.
    useEffect(() => {
        results.current?.querySelector(`.${styles.selected}`)?.scrollIntoView({ block: "nearest" })
    }, [selected])

    let message: string | null = null
    if (searchQuery.error) {
        message = `The search failed. ${searchQuery.error.message}`
    } else if (!query) {
        message =
            "Searches every file as it was at this commit, not only the files the commit changed. Capital letters make the search match case."
    } else if (fileHits.length + lineHits.length === 0) {
        message = searchQuery.isFetching ? "Searching…" : "Nothing found."
    }

    return (
        <Dialog ref={dialog} className={styles.dialog} startsOn={field} onClose={props.onClose}>
            <DialogHeader closeLabel="Close the search">
                <p className={styles.commit}>
                    <span className={styles.commitNumber}>Commit {props.number}</span>
                    <span className={styles.commitSubject}>{commit.subject}</span>
                    <code className={styles.commitSha}>{shortSha(commit.sha)}</code>
                </p>
            </DialogHeader>
            <div className={styles.searchRow}>
                <input
                    className={styles.input}
                    ref={field}
                    type="search"
                    placeholder="Search file names and code at this commit"
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                            event.preventDefault()
                            moveSelection(event.key === "ArrowDown" ? 1 : -1)
                        }
                    }}
                />
            </div>

            <div className={styles.columns}>
                <div className={styles.results} ref={results}>
                    {message && <p className={styles.note}>{message}</p>}

                    {fileHits.length > 0 && (
                        <Section
                            title="Files"
                            count={fileHits.length}
                            isOpen={areFilesOpen}
                            onToggle={() => setAreFilesOpen(!areFilesOpen)}
                        >
                            {fileHits.map((hit) => {
                                const { directory, name } = splitPath(hit.path)

                                return (
                                    <button
                                        key={hit.path}
                                        type="button"
                                        className={`${styles.hit} ${hit === selected ? styles.selected : ""}`}
                                        onClick={() => setSelected(hit)}
                                    >
                                        <span className={styles.fileName}>{name}</span>
                                        <PathText path={directory} className={styles.fileDirectory} />
                                    </button>
                                )
                            })}
                        </Section>
                    )}

                    {lineHits.length > 0 && (
                        <Section
                            title="Code"
                            count={result?.isTruncated ? `${lineHits.length}+` : lineHits.length}
                            isOpen={isCodeOpen}
                            onToggle={() => setIsCodeOpen(!isCodeOpen)}
                        >
                            {lineHits.map((hit, position) => (
                                <div key={`${hit.path}:${hit.line}`}>
                                    {lineHits[position - 1]?.path !== hit.path && (
                                        <PathText path={hit.path} className={styles.matchPath} />
                                    )}
                                    <button
                                        type="button"
                                        className={`${styles.hit} ${hit === selected ? styles.selected : ""}`}
                                        onClick={() => setSelected(hit)}
                                    >
                                        <span className={styles.lineNumber}>{hit.line}</span>
                                        <span className={styles.lineText}>{hit.text?.trim()}</span>
                                    </button>
                                </div>
                            ))}
                        </Section>
                    )}

                    {result?.isTruncated && (
                        <p className={styles.note}>There are more results than shown. Narrow the search.</p>
                    )}
                </div>

                <div className={styles.viewer} ref={viewer}>
                    {!selected && (
                        <p className={styles.note}>Pick a result to see the file as it was at this commit.</p>
                    )}
                    {selected && (
                        <>
                            <div className={styles.viewerHeader}>
                                <PathText
                                    path={selected.line === null ? selected.path : `${selected.path}:${selected.line}`}
                                    className={styles.viewerPath}
                                />
                                <button
                                    type="button"
                                    className={styles.iconButton}
                                    aria-label="Close this file"
                                    title="Close this file"
                                    onClick={() => setSelected(null)}
                                >
                                    <CloseIcon />
                                </button>
                            </div>
                            {contents === undefined && <p className={styles.note}>Loading the file…</p>}
                            {contents === null && (
                                <p className={styles.note}>This file does not exist at this commit.</p>
                            )}
                            {typeof contents === "string" && (
                                <File
                                    key={selected.path}
                                    file={{ name: selected.path, contents }}
                                    options={fileOptions}
                                    selectedLines={
                                        selected.line === null ? null : { start: selected.line, end: selected.line }
                                    }
                                />
                            )}
                        </>
                    )}
                </div>
            </div>
        </Dialog>
    )
}

/** A titled part of the results that can be folded away, with how many results it holds. */
function Section(props: {
    title: string
    /** How many results it holds, or that many "and more" when the search was cut short. */
    count: number | string
    isOpen: boolean
    onToggle: () => void
    children: ReactNode
}) {
    return (
        <section>
            <button type="button" className={styles.heading} aria-expanded={props.isOpen} onClick={props.onToggle}>
                <Chevron isOpen={props.isOpen} inheritsColor />
                {props.title}
                <span className={styles.count}>{props.count}</span>
            </button>
            {props.isOpen && props.children}
        </section>
    )
}
