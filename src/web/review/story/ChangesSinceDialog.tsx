import { parsePatchFiles } from "@pierre/diffs"
import { FileDiff } from "@pierre/diffs/react"
import { useQuery } from "@tanstack/react-query"
import { useMemo, useRef } from "react"

import type { ChangeSelection } from "../../../shared/review"
import { trpc } from "../../api"
import { Dialog, DialogHeader, DialogTitle } from "../../Dialog"
import { shortSha } from "../../format"
import { PathText } from "../../PathText"
import { useDiffOptions } from "../useDiffOptions"

// The same frame as a file's story: a large dialog with a header, a path and a diff.
import styles from "./FileStoryDialog.module.css"

type ChangesSinceDialogProps = {
    reviewId: string
    path: string
    /**
     * What the file is compared with: the commit it was in when it was marked as `reviewed`, or the one the
     * `branch` has in this chapter's place while Claude's changes to the chapter are not pushed.
     */
    comparedWith: "reviewed" | "branch"
    /** The commit the file is compared with. */
    earlierSha: string
    /** The commit the file is in now. */
    currentSha: string
    diffStyle: "split" | "unified"
    wrapLines: boolean
    onClose: () => void
}

/**
 * What happened to a file since it was marked as reviewed: the file as the commit left it then, compared with
 * the file as the commit leaves it now. It is for the commit that had something folded into it after it was
 * read, so only the folded-in part has to be read again.
 *
 * It shows what Claude folded into a chapter the same way: the file as the branch has it, compared with the file
 * with Claude's changes, which are not pushed.
 */
export function ChangesSinceDialog(props: ChangesSinceDialogProps) {
    const { reviewId, path } = props
    const dialog = useRef<HTMLDialogElement>(null)

    const selection = useMemo(
        (): ChangeSelection => ({ kind: "range", fromSha: props.earlierSha, toSha: props.currentSha }),
        [props.earlierSha, props.currentSha],
    )
    const patchQuery = useQuery(
        trpc.reviews.filePatch.queryOptions({ reviewId, selection, paths: [path] }, { staleTime: Infinity }),
    )
    const fileDiff = useMemo(
        () => parsePatchFiles(patchQuery.data?.patch ?? "").flatMap((parsedPatch) => parsedPatch.files)[0],
        [patchQuery.data],
    )
    const diffOptions = useDiffOptions(reviewId, selection, {
        diffStyle: props.diffStyle,
        wrapLines: props.wrapLines,
    })

    const isClaudes = props.comparedWith === "branch"
    const name = path.slice(path.lastIndexOf("/") + 1)
    let note: string | null = null
    if (patchQuery.isError) {
        note = `The version ${isClaudes ? "the branch has" : "you reviewed"} (${shortSha(props.earlierSha)}) could not be read. ${patchQuery.error.message}`
    } else if (patchQuery.isPending) {
        note = "Loading the diff…"
    } else if (!fileDiff) {
        note = `The file's text is the same as ${isClaudes ? "the branch has it" : "when you reviewed it"}. Its diff changed because the code before this commit did.`
    }

    return (
        <Dialog ref={dialog} className={styles.dialog} startsOn="dialog" onClose={props.onClose}>
            <DialogHeader className={styles.header}>
                <div className={styles.heading}>
                    <DialogTitle>
                        {isClaudes ? `What Claude changed in ${name}` : `Since you reviewed ${name}`}
                    </DialogTitle>
                    <PathText path={path} className={styles.path} />
                </div>
            </DialogHeader>

            <div className={styles.shown}>
                {isClaudes ? (
                    <span className={styles.shownText}>
                        From the file as the branch has it in this chapter (<code>{shortSha(props.earlierSha)}</code>)
                        to the file with Claude's changes (<code>{shortSha(props.currentSha)}</code>), which are not
                        pushed. This includes what Claude changed in the file in the chapters before this one.
                    </span>
                ) : (
                    <span className={styles.shownText}>
                        From the file as you reviewed it (<code>{shortSha(props.earlierSha)}</code>) to the file as it
                        is now (<code>{shortSha(props.currentSha)}</code>). After a rebase this includes what the new
                        base changed in the file.
                    </span>
                )}
            </div>

            <div className={styles.body}>
                {fileDiff && !note ? (
                    <FileDiff fileDiff={fileDiff} options={diffOptions} />
                ) : (
                    <p className={styles.note}>{note}</p>
                )}
            </div>
        </Dialog>
    )
}
