import { parsePatchFiles } from "@pierre/diffs"
import { FileDiff } from "@pierre/diffs/react"
import { useQuery } from "@tanstack/react-query"
import { useMemo, useRef, useState } from "react"

import type { ChangeSelection, ReadyReviewSnapshot } from "../../../shared/review"
import { trpc } from "../../api"
import { Chevron } from "../../Chevron"
import { Dialog, DialogHeader, DialogTitle } from "../../Dialog"
import { shortSha } from "../../format"
import { useDiffOptions } from "../useDiffOptions"

import styles from "./FileStoryDialog.module.css"

type FileStoryDialogProps = {
    snapshot: ReadyReviewSnapshot
    path: string
    /** The commit being read when the story was opened. */
    startAtSha: string
    diffStyle: "split" | "unified"
    wrapLines: boolean
    onClose: () => void
}

/**
 * A file's story: the file followed through every commit of the review that changes it, always compared with
 * the review's base.
 *
 * Each of those commits is a chapter. Picking one shows the file as that commit left it, and the last chapter
 * shows what the file ends up as. A history that adds, removes and re-adds something can be stepped through
 * here without leaving the commit being read. The story opens on the chapter of the commit it was opened from.
 *
 * A chapter is a small chip with its number and what it did to the file, so a file changed by many commits
 * still fits in a row or two, and the left and right arrow keys step through them.
 */
export function FileStoryDialog(props: FileStoryDialogProps) {
    const { snapshot, path } = props
    const reviewId = snapshot.review.id
    const dialog = useRef<HTMLDialogElement>(null)
    const [showWholeFile, setShowWholeFile] = useState(false)
    const chapters = useMemo(
        () =>
            snapshot.commits.flatMap((commit, position) => {
                const change = commit.files.find((file) => file.path === path || file.previousPath === path)

                return change ? [{ commit, number: position + 1, change }] : []
            }),
        [snapshot.commits, path],
    )
    /** The chapter shown, as an index into `chapters`. */
    const [chapterIndex, setChapterIndex] = useState(() =>
        Math.max(
            0,
            chapters.findIndex(({ commit }) => commit.sha === props.startAtSha),
        ),
    )
    const chapter = chapters[chapterIndex]
    const lastIndex = chapters.length - 1

    // Every name the file has had in the review, so a rename along the way still reads as one file.
    const paths = useMemo(
        () => [...new Set([path, ...chapters.flatMap(({ change }) => [change.path, change.previousPath ?? path])])],
        [chapters, path],
    )

    const selection = useMemo(
        (): ChangeSelection => ({
            kind: "range",
            fromSha: snapshot.mergeBaseSha,
            toSha: chapter?.commit.sha ?? snapshot.headSha,
        }),
        [snapshot.mergeBaseSha, snapshot.headSha, chapter],
    )
    const patchQuery = useQuery(
        trpc.reviews.filePatch.queryOptions({ reviewId, selection, paths }, { staleTime: Infinity }),
    )
    const fileDiff = useMemo(
        () => parsePatchFiles(patchQuery.data?.patch ?? "").flatMap((parsedPatch) => parsedPatch.files)[0],
        [patchQuery.data],
    )
    const diffOptions = useDiffOptions(reviewId, selection, {
        diffStyle: props.diffStyle,
        wrapLines: props.wrapLines,
        showWholeFile,
    })

    function step(direction: 1 | -1): void {
        setChapterIndex((current) => Math.min(lastIndex, Math.max(0, current + direction)))
    }

    return (
        <Dialog
            ref={dialog}
            className={styles.dialog}
            // The dialog itself, not its first control, so the arrow keys step through chapters at once.
            startsOn="dialog"
            onClose={props.onClose}
            onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault()
                    step(event.key === "ArrowLeft" ? -1 : 1)
                } else if (event.key.toLowerCase() === "w" && !event.ctrlKey && !event.metaKey && !event.altKey) {
                    event.preventDefault()
                    setShowWholeFile((current) => !current)
                }
            }}
        >
            <DialogHeader className={styles.header} closeLabel="Close the story">
                <div className={styles.heading}>
                    <DialogTitle>Story of {path.slice(path.lastIndexOf("/") + 1)}</DialogTitle>
                    <p className={styles.path}>{path}</p>
                </div>
                <label className={styles.wholeFile} title="Show the whole file with the changes marked in it (W)">
                    <input
                        type="checkbox"
                        checked={showWholeFile}
                        onChange={(event) => setShowWholeFile(event.target.checked)}
                    />
                    Whole file
                </label>
            </DialogHeader>

            <div className={styles.chapters}>
                <button
                    type="button"
                    className={styles.step}
                    disabled={chapterIndex === 0}
                    aria-label="Previous chapter"
                    title="Previous chapter (←)"
                    onClick={() => step(-1)}
                >
                    <span className={styles.back}>
                        <Chevron isOpen={false} inheritsColor />
                    </span>
                </button>
                {chapters.map(({ commit, number, change }, index) => (
                    <button
                        key={commit.sha}
                        type="button"
                        className={`${styles.chip} ${index === chapterIndex ? styles.selected : ""}`}
                        aria-pressed={index === chapterIndex}
                        title={`Chapter ${number}: ${commit.subject}`}
                        onClick={() => setChapterIndex(index)}
                    >
                        <span className={styles.chipNumber}>{number}</span>
                        <span className={styles.chipSha}>{shortSha(commit.sha)}</span>
                        {change.additions > 0 && <span className={styles.additions}>+{change.additions}</span>}
                        {change.deletions > 0 && <span className={styles.deletions}>−{change.deletions}</span>}
                    </button>
                ))}
                <button
                    type="button"
                    className={styles.step}
                    disabled={chapterIndex >= lastIndex}
                    aria-label="Next chapter"
                    title="Next chapter (→)"
                    onClick={() => step(1)}
                >
                    <Chevron isOpen={false} inheritsColor />
                </button>
            </div>

            {chapter && (
                <div className={styles.shown}>
                    <span className={styles.shownText}>
                        <strong>
                            After chapter {chapter.number}
                            {chapterIndex === lastIndex && chapters.length > 1 && " (the last)"}
                        </strong>{" "}
                        · {chapter.commit.subject}
                    </span>
                </div>
            )}

            <div className={styles.body}>
                {fileDiff ? (
                    // Keyed by what is shown, so switching versions starts a fresh diff instead of patching one.
                    <FileDiff key={chapter?.commit.sha} fileDiff={fileDiff} options={diffOptions} />
                ) : (
                    <p className={styles.note}>
                        {patchQuery.isPending
                            ? "Loading the diff…"
                            : "The file is exactly as it was at the base here: the changes to it so far cancel out."}
                    </p>
                )}
            </div>
        </Dialog>
    )
}
