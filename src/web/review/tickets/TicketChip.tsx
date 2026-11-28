import { useMutation } from "@tanstack/react-query"
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"

import { canMove, REVIEW_STATE_NAMES, type Ticket, type TicketMove } from "../../../shared/ticket"
import { queryClient, trpc } from "../../api"
import { ExternalLinkIcon } from "../../icons"
import { useKeptInside } from "../../useKeptInside"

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
 * A ticket's chip that opens, under it, what there is to know and do about the ticket: its state, its whole
 * title, the way to it in Linear and, while it is not in review yet, the button that moves it there. Pressing
 * anywhere else or Escape closes it. It is all spans, so it can stand in a line of text.
 *
 * With `isShortOnPhone`, the chip on a phone is the dot and the id only, and the state is in the details.
 */
export function TicketDetailsChip(props: { ticket: Ticket; className?: string; isShortOnPhone?: boolean }) {
    const { ticket } = props
    const [isOpen, setIsOpen] = useState(false)
    const holder = useRef<HTMLSpanElement>(null)
    const chip = useRef<HTMLButtonElement>(null)
    const details = useRef<HTMLSpanElement>(null)
    const detailsId = useId()

    useKeptInside(details, isOpen)

    useEffect(() => {
        if (!isOpen) {
            return
        }

        function closeOnOutsidePress(event: PointerEvent): void {
            if (!holder.current?.contains(event.target as Node)) {
                setIsOpen(false)
            }
        }

        document.addEventListener("pointerdown", closeOnOutsidePress)

        return () => document.removeEventListener("pointerdown", closeOnOutsidePress)
    }, [isOpen])

    function onKeyDown(event: KeyboardEvent<HTMLSpanElement>): void {
        // Escape closes the details first, and goes no further: the page's own Escape leaves the overview.
        if (isOpen && event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            setIsOpen(false)
            chip.current?.focus()
        }
    }

    const chipClassName = props.isShortOnPhone ? `${styles.chip} ${styles.shortOnPhone}` : styles.chip

    return (
        <span ref={holder} className={`${styles.detailsHolder} ${props.className ?? ""}`} onKeyDown={onKeyDown}>
            <button
                ref={chip}
                type="button"
                className={chipClassName}
                aria-haspopup="dialog"
                aria-expanded={isOpen}
                aria-controls={isOpen ? detailsId : undefined}
                onClick={() => setIsOpen(!isOpen)}
            >
                <TicketDot ticket={ticket} />
                {ticket.identifier}
                <span className={styles.state}>{ticket.stateName}</span>
            </button>
            {isOpen && (
                <span
                    ref={details}
                    id={detailsId}
                    className={styles.details}
                    role="dialog"
                    aria-label={ticket.identifier}
                >
                    <span className={styles.detailsState}>
                        <TicketDot ticket={ticket} />
                        {ticket.stateName}
                    </span>
                    <span className={styles.detailsTitle}>{ticket.title}</span>
                    <span className={styles.detailsActions}>
                        {canMove(ticket, "inReview") && (
                            <MoveTicketButton identifier={ticket.identifier} move="inReview" />
                        )}
                        <a className={styles.linearLink} href={ticket.url} target="_blank" rel="noreferrer">
                            Open in Linear <ExternalLinkIcon />
                        </a>
                    </span>
                </span>
            )}
        </span>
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
