import { useEffect, useRef, useState } from "react"

import { copyText } from "../../copyText"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import { CopyIcon } from "../../icons"
import { Keys } from "../../Keys"
import notesStyles from "../notes/NotesDialog.module.css"
import approveStyles from "../pullRequest/ApproveDialog.module.css"

/** What the reader's agent is asked to write the recipe with: the /chapters skill's own command for it. */
const RECIPE_COMMAND = "/chapters recipe"

/** How long the footer says "Copied" after a copy, as the Notes dialog does. */
const SAY_COPIED_FOR_MILLISECONDS = 2400

/**
 * Opens in place of the "Take screens" dialog in a repository without a recipe, where no run can start. A recipe
 * is mostly answers only the repository and its owner have, so the reader's agent writes it, and the button
 * copies the command for the agent's thread. It is drawn as the Approve dialog is, with the Notes dialog's copy
 * button, and closes from its header.
 */
export function RecipeMissingDialog(props: { onClose: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null)
    const copyButton = useRef<HTMLButtonElement>(null)
    const [outcome, setOutcome] = useState<string | null>(null)

    function copy(): void {
        setOutcome(copyText(RECIPE_COMMAND) ? "Copied" : "The clipboard could not be written to.")
    }

    useEffect(() => {
        if (outcome === null) {
            return
        }

        const timer = window.setTimeout(() => setOutcome(null), SAY_COPIED_FOR_MILLISECONDS)

        return () => window.clearTimeout(timer)
    }, [outcome])

    return (
        <Dialog
            ref={dialog}
            className={approveStyles.dialog}
            startsOn={copyButton}
            onClose={props.onClose}
            onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault()
                    copy()
                }
            }}
        >
            <DialogHeader>
                <DialogTitle>Take screens</DialogTitle>
            </DialogHeader>

            <div className={approveStyles.body}>
                <p>
                    This repository has no screens recipe yet, so Chapters can't start its app. Your agent writes one
                    with <code>{RECIPE_COMMAND}</code>, run in this repository.
                </p>
            </div>

            <DialogFooter className={approveStyles.footer}>
                <span className={notesStyles.hint} role="status">
                    {outcome}
                </span>
                <button
                    ref={copyButton}
                    type="button"
                    className={`${notesStyles.button} ${notesStyles.primary}`}
                    onClick={copy}
                >
                    <CopyIcon /> Copy command <Keys>Ctrl ↵</Keys>
                </button>
            </DialogFooter>
        </Dialog>
    )
}
