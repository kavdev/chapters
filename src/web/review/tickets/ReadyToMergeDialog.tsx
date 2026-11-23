import { useMutation } from "@tanstack/react-query"
import { useRef } from "react"

import { REVIEW_STATE_NAMES, type Ticket } from "../../../shared/ticket"
import { queryClient, trpc } from "../../api"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import styles from "../pullRequest/ApproveDialog.module.css"

import { TicketChip } from "./TicketChip"

/**
 * Offers to move a ticket to "Ready to Merge", at the moment the last file of the chapters that name it is marked
 * as reviewed. It is the one change of status the page asks about by itself.
 */
export function ReadyToMergeDialog(props: { ticket: Ticket; onClose: () => void }) {
    const { ticket } = props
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
                <DialogTitle>Move {ticket.identifier} to Ready to Merge?</DialogTitle>
            </DialogHeader>

            <div className={styles.body}>
                <p>
                    Every file in the chapters that name this ticket is reviewed. It is still in{" "}
                    <strong>{ticket.stateName}</strong> in Linear.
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
                    onClick={() => move.mutate({ identifier: ticket.identifier, move: "readyToMerge" })}
                >
                    {move.isPending ? "Moving…" : `Move to ${REVIEW_STATE_NAMES.readyToMerge}`}
                </button>
            </DialogFooter>
        </Dialog>
    )
}
