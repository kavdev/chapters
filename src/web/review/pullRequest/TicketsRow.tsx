import type { ReviewTicket } from "../../../shared/ticket"
import { TicketDetailsChip } from "../tickets/TicketChip"
import { groupedByRelation } from "../tickets/tickets"

import { CheckStateIcon } from "./CheckStateIcon"
import styles from "./PullRequestPage.module.css"
import { ReadinessRow } from "./ReadinessRow"

/**
 * The pull request's Linear tickets under how the pull request is tied to them ("Closes", "Part of"), each with its
 * status and title. Pressing a ticket's chip opens its details, with the button that moves it into review while it
 * is not there yet. The mark beside the row is green once every ticket is past the review.
 */
export function TicketsRow(props: { tickets: readonly ReviewTicket[] }) {
    const isPastReview = props.tickets.every((ticket) => ticket.stage === "afterReview" || ticket.stage === "closed")

    return (
        <ReadinessRow
            label="Tickets"
            icon={<CheckStateIcon state={isPastReview ? "passed" : "pending"} label="Tickets" />}
        >
            <div className={styles.ticketsWidth}>
                <ul className={styles.tickets}>
                    {groupedByRelation(props.tickets).map(({ ticket, isFirstOfRelation }) => (
                        <li key={ticket.identifier}>
                            <span
                                className={
                                    isFirstOfRelation
                                        ? styles.ticketRelation
                                        : `${styles.ticketRelation} ${styles.repeatedRelation}`
                                }
                            >
                                {ticket.relation}
                            </span>
                            <TicketDetailsChip ticket={ticket} className={styles.ticketChip} />
                            <span className={styles.ticketTitle}>{ticket.title}</span>
                        </li>
                    ))}
                </ul>
            </div>
        </ReadinessRow>
    )
}
