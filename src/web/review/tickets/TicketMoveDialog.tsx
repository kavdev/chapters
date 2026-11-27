import { useMutation } from "@tanstack/react-query"
import { useRef } from "react"

import { REVIEW_STATE_NAMES, type Ticket, type TicketMove } from "../../../shared/ticket"
import { queryClient, trpc } from "../../api"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import styles from "../pullRequest/ApproveDialog.module.css"

import { TicketChip } from "./TicketChip"

/** Why the page offers each move, in the words of the dialog. */
const REASONS: Record<TicketMove, string> = {
    inReview: "You started reviewing the chapters that name this ticket.",
    readyToMerge: "Every file in the chapters that name this ticket is reviewed.",
}

/**
 * Offers to move a ticket on, at the moment a file of the chapters that name it is marked as reviewed: to "In
 * Review" while the ticket is still ahead of it, and to "Ready to Merge" when the file is the last of those
 * chapters. They are the only changes of status the page asks about by itself.
 */
export function TicketMoveDialog(props: { ticket: Ticket; move: TicketMove; onClose: () => void }) {
    const { ticket, move: offeredMove } = props
    const stateName = REVIEW_STATE_NAMES[offeredMove]
    const dialog = useRef<HTMLDialogElement>(null)
    const confirmButton = useRef<HTMLButtonElement>(null)

    const move = useMutation(
        trpc.tickets.move.mutationOptions({
            onSuccess: () => {
                void queryClient.invalidateQueries(trpc.tickets.pathFilter())
                dialog.current?.close()
            },
        }),
    )

    return (
        <Dialog ref={dialog} className={styles.dialog} startsOn={confirmButton} onClose={props.onClose}>
            <DialogHeader>
                <DialogTitle>
                    Move {ticket.identifier} to {stateName}?
                </DialogTitle>
            </DialogHeader>

            <div className={styles.body}>
                <p>
                    {REASONS[offeredMove]} It is still in <strong>{ticket.stateName}</strong> in Linear.
                </p>
                <p className={styles.ticketLine}>
                    <TicketChip ticket={ticket} /> {ticket.title}
                </p>
                {move.isError && (
                    <p className={styles.error} role="alert">
                        Linear did not take it. {move.error.message}
                    </p>
                )}
            </div>

            <DialogFooter className={styles.footer}>
                <button type="button" className={styles.cancel} onClick={() => dialog.current?.close()}>
                    Not now
                </button>
                <button
                    ref={confirmButton}
                    type="button"
                    className={styles.confirm}
                    disabled={move.isPending}
                    onClick={() => move.mutate({ identifier: ticket.identifier, move: offeredMove })}
                >
                    {move.isPending ? "Moving…" : `Move to ${stateName}`}
                </button>
            </DialogFooter>
        </Dialog>
    )
}
