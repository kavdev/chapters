import { canMove, type ReviewTicket } from "../../../shared/ticket"
import { MoveTicketButton, TicketChip } from "../tickets/TicketChip"

import { CheckStateIcon } from "./CheckStateIcon"
import styles from "./PullRequestPage.module.css"
import { ReadinessRow } from "./ReadinessRow"

/**
 * The pull request's Linear tickets, each with how the pull request is tied to it ("Closes", "Part of") and its
 * status. One that is not in review yet can be moved there from here. The mark beside the row is green once every ticket is past the review.
 */
export function TicketsRow(props: { tickets: readonly ReviewTicket[] }) {
    const isPastReview = props.tickets.every((ticket) => ticket.stage === "afterReview" || ticket.stage === "closed")

    return (
        <ReadinessRow
            label="Tickets"
            icon={<CheckStateIcon state={isPastReview ? "passed" : "pending"} label="Tickets" />}
        >
            <ul className={styles.tickets}>
                {props.tickets.map((ticket) => (
                    <li key={ticket.identifier}>
                        <span className={styles.ticketRelation}>{ticket.relation}</span>
                        <TicketChip ticket={ticket} />
                        <span className={styles.ticketTitle}>{ticket.title}</span>
                        <span className={styles.ticketAction}>
                            {canMove(ticket, "inReview") && (
                                <MoveTicketButton identifier={ticket.identifier} move="inReview" />
                            )}
                        </span>
                    </li>
                ))}
            </ul>
        </ReadinessRow>
    )
}
