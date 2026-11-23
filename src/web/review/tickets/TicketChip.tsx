import { useMutation } from "@tanstack/react-query"

import { REVIEW_STATE_NAMES, type Ticket, type TicketMove } from "../../../shared/ticket"
import { queryClient, trpc } from "../../api"

import styles from "./TicketChip.module.css"

/** A dot in the color the ticket's state has in Linear. */
export function TicketDot(props: { ticket: Ticket }) {
    return <span className={styles.dot} style={{ background: props.ticket.stateColor }} />
}

/**
 * A Linear ticket as a chip: a dot in its state's color, its id and the state's name. It is a link to the ticket,
 * and pointing at it shows the ticket's title.
 */
export function TicketChip(props: { ticket: Ticket }) {
    const { ticket } = props

    return (
        <a className={styles.chip} href={ticket.url} target="_blank" rel="noreferrer" title={ticket.title}>
            <TicketDot ticket={ticket} />
            {ticket.identifier}
            <span className={styles.state}>{ticket.stateName}</span>
        </a>
    )
}

/**
 * A button that moves a ticket to "In Review" or "Ready to Merge" in Linear. The chips and banners that show the
 * ticket's state follow by themselves: the server tells every open page that a ticket changed.
 */
export function MoveTicketButton(props: { identifier: string; move: TicketMove; className?: string }) {
    const move = useMutation(
        trpc.tickets.move.mutationOptions({
            onSuccess: () => queryClient.invalidateQueries(trpc.tickets.pathFilter()),
        }),
    )

    return (
        <>
            <button
                type="button"
                className={props.className ?? styles.move}
                disabled={move.isPending}
                onClick={() => move.mutate({ identifier: props.identifier, move: props.move })}
            >
                {move.isPending ? "Moving…" : `Move to ${REVIEW_STATE_NAMES[props.move]}`}
            </button>
            {move.isError && (
                <span className={styles.error} role="alert">
                    {move.error.message}
                </span>
            )}
        </>
    )
}
