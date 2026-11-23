import { useRef, useState } from "react"

import type { PullRequestOverview } from "../../../shared/pullRequest"
import { REVIEW_STATE_NAMES, type Ticket } from "../../../shared/ticket"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import { TicketChip } from "../tickets/TicketChip"

import styles from "./ApproveDialog.module.css"

type ApproveDialogProps = {
    overview: PullRequestOverview
    /** What still stands in the way of approving, as sentences. Empty when the pull request is ready. */
    blockers: readonly string[]
    /** The pull request's tickets that are not at "Ready to Merge" yet. Approving offers to move them there. */
    tickets: readonly Ticket[]
    isPending: boolean
    /** Why the last attempt failed, when it did. */
    error: string | null
    /** Approves, then moves the tickets with these ids to "Ready to Merge". */
    onApprove: (ticketIdentifiers: string[]) => void
    onClose: () => void
}

/**
 * Asks before a pull request is approved, because approving is something other people see. It says what will be
 * sent to GitHub, and lists what is not ready yet when something isn't. Approving anyway stays possible: the
 * reader may know why a failed check or an unread file doesn't matter.
 *
 * Approving a pull request and calling its tickets ready to merge are one judgment, so the dialog offers to move
 * the tickets as well. Each is ticked to begin with and can be left out.
 */
export function ApproveDialog(props: ApproveDialogProps) {
    const { overview, blockers } = props
    const dialog = useRef<HTMLDialogElement>(null)
    const cancelButton = useRef<HTMLButtonElement>(null)
    const approveButton = useRef<HTMLButtonElement>(null)
    const isReady = blockers.length === 0
    const [skippedTickets, setSkippedTickets] = useState<ReadonlySet<string>>(new Set())
    const chosenTickets = props.tickets.filter((ticket) => !skippedTickets.has(ticket.identifier))

    function toggleTicket(identifier: string): void {
        setSkippedTickets((current) => {
            const next = new Set(current)
            if (!next.delete(identifier)) {
                next.add(identifier)
            }

            return next
        })
    }

    return (
        <Dialog
            ref={dialog}
            className={styles.dialog}
            // Enter should do the expected thing: approve when everything is ready, and cancel when something is
            // not, so that approving anyway takes reaching for the button. The dialog reads this on opening only,
            // so the focus does not jump when a check finishes while the dialog is up.
            startsOn={isReady ? approveButton : cancelButton}
            onClose={props.onClose}
        >
            <DialogHeader>
                <DialogTitle>Approve #{overview.number}?</DialogTitle>
            </DialogHeader>

            <div className={styles.body}>
                {overview.isOwn ? (
                    <p>
                        This is your own pull request, and GitHub does not let an author approve their own. So this
                        posts the comment <code>/approve</code> on it, which the repository's bot acts on.
                    </p>
                ) : (
                    <p>This submits an approving review on GitHub as you.</p>
                )}

                {blockers.length > 0 && (
                    <div className={styles.blockers}>
                        <p className={styles.blockersTitle}>Not ready yet</p>
                        <ul>
                            {blockers.map((blocker) => (
                                <li key={blocker}>{blocker}</li>
                            ))}
                        </ul>
                    </div>
                )}

                {props.tickets.length > 0 && (
                    <div className={styles.tickets}>
                        <p className={styles.ticketsTitle}>Also move to {REVIEW_STATE_NAMES.readyToMerge} in Linear</p>
                        {props.tickets.map((ticket) => (
                            <label key={ticket.identifier} className={styles.ticketOption}>
                                <input
                                    type="checkbox"
                                    checked={!skippedTickets.has(ticket.identifier)}
                                    onChange={() => toggleTicket(ticket.identifier)}
                                />
                                <TicketChip ticket={ticket} />
                                <span className={styles.ticketTitle}>{ticket.title}</span>
                            </label>
                        ))}
                    </div>
                )}

                {props.error && (
                    <p className={styles.error} role="alert">
                        GitHub did not take it. {props.error}
                    </p>
                )}
            </div>

            <DialogFooter className={styles.footer}>
                <button
                    ref={cancelButton}
                    type="button"
                    className={styles.cancel}
                    onClick={() => dialog.current?.close()}
                >
                    Cancel
                </button>
                <button
                    ref={approveButton}
                    type="button"
                    className={styles.confirm}
                    disabled={props.isPending}
                    onClick={() => props.onApprove(chosenTickets.map((ticket) => ticket.identifier))}
                >
                    {props.isPending ? "Approving…" : isReady ? "Approve" : "Approve anyway"}
                </button>
            </DialogFooter>
        </Dialog>
    )
}
