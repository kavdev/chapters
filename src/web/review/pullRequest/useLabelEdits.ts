import { useCallback, useMemo, useRef, useState } from "react"

import type { Label, RepositoryLabel } from "../../../shared/label"
import { client, queryClient, trpc } from "../../api"

import {
    changeOf,
    isShownOn,
    namesOf,
    shownLabels,
    type LabelEdit,
    type LabelEditState,
    type ShownLabel,
} from "./labelEdits"

/** A label the repository's list has not given yet, drawn in gray until it has. */
function plainLabel(name: string): Label {
    return { name, color: "9c9c9e", description: "" }
}

/**
 * The pull request's labels as the overview shows them, and the edits that change them on GitHub.
 *
 * Nothing waits for an edit: its label is drawn the moment it is made, marked as being written, until GitHub
 * has taken it. GitHub answers with the labels the pull request has then, and those take the place of the
 * overview's own, so nothing else is read again. Its refusal stays in place with its reason, to be tried again
 * or dismissed.
 */
export function useLabelEdits(
    reviewId: string,
    applied: readonly Label[] | undefined,
    repositoryLabels: readonly RepositoryLabel[] | undefined,
) {
    const [edits, setEdits] = useState<readonly LabelEditState[]>([])
    /** The writes to GitHub in the order they were made, the last one at the end. */
    const queue = useRef<Promise<void>>(Promise.resolve())

    const shown = useMemo((): ShownLabel[] => {
        const byName = new Map((repositoryLabels ?? []).map((label) => [label.name, label]))

        return shownLabels(applied ?? [], edits, (name) => byName.get(name) ?? plainLabel(name))
    }, [applied, edits, repositoryLabels])

    const run = useCallback(
        async (edit: LabelEdit): Promise<void> => {
            const touched = new Set(namesOf(edit))
            // A new edit of a label takes the place of an older one GitHub refused.
            setEdits((current) => [
                ...current.filter((each) => !namesOf(each.edit).some((name) => touched.has(name))),
                { edit, reason: null },
            ])

            // One write at a time, however fast they are made. Each answer then holds the writes before it, so an
            // older one can't undo a newer one on the page, and GitHub, which slows a client down for writes in a
            // burst, gets them one after another.
            const write = queue.current.then(async () => {
                try {
                    const labels =
                        edit.kind === "addAgain"
                            ? await client.pullRequest.addLabelAgain.mutate({ reviewId, name: edit.name })
                            : await client.pullRequest.editLabels.mutate({ reviewId, ...changeOf(edit) })
                    queryClient.setQueryData(trpc.pullRequest.overview.queryKey({ reviewId }), (overview) =>
                        overview ? { ...overview, labels } : overview,
                    )
                    setEdits((current) => current.filter((each) => each.edit !== edit))
                } catch (error) {
                    const reason = error instanceof Error ? error.message : String(error)
                    setEdits((current) => current.map((each) => (each.edit === edit ? { edit, reason } : each)))
                }
            })
            queue.current = write

            return write
        },
        [reviewId],
    )

    const dismiss = useCallback((edit: LabelEdit) => {
        setEdits((current) => current.filter((each) => each.edit !== edit))
    }, [])

    /** Whether a label counts as on: GitHub has it, or it is on its way there. */
    const isOn = useCallback(
        (name: string) => shown.some((each) => each.label.name === name && isShownOn(each)),
        [shown],
    )

    /** Whether an edit of the label is being written, which holds back another one until it is done. */
    const isBusy = useCallback(
        (name: string) => edits.some((each) => each.reason === null && namesOf(each.edit).includes(name)),
        [edits],
    )

    return { shown, edits, run, dismiss, isOn, isBusy }
}

export type LabelEdits = ReturnType<typeof useLabelEdits>
