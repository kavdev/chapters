import type { CommitSummary } from "../../shared/review"
import type { Ticket } from "../../shared/ticket"
import { CopyButton } from "../CopyButton"
import { formatDate, formatDay, shortSha } from "../format"

import styles from "./CommitMessage.module.css"
import { MoveTicketButton, TicketChip } from "./tickets/TicketChip"
import { splitAtTickets } from "./tickets/tickets"

/**
 * Splits a commit body into its prose and its trailers, the `Key: value` lines git puts in the last paragraph
 * (`Co-Authored-By: …`). The trailers are shown smaller, so the body reads as the explanation it is.
 */
function splitTrailers(body: string): { prose: string; trailers: string[] } {
    const paragraphs = body.split(/\n{2,}/)
    const lastParagraph = paragraphs.at(-1) ?? ""
    const lastLines = lastParagraph.split("\n")

    if (lastLines.every((line) => /^[A-Za-z][A-Za-z-]*: \S/.test(line))) {
        return { prose: paragraphs.slice(0, -1).join("\n\n"), trailers: lastLines }
    }

    return { prose: body, trailers: [] }
}

/**
 * The commit's subject and body in full, then its trailers, and under them the byline: who wrote it, when, its
 * SHA, and the Linear tickets its message names, each with its status. A ticket that has not been taken into
 * review yet has the button that does so beside it.
 */
export function CommitMessage(props: { commit: CommitSummary; tickets: readonly Ticket[] }) {
    const { commit } = props
    const { prose, trailers } = splitTrailers(commit.body)

    return (
        <header className={styles.message}>
            <h2 className={styles.subject}>
                {/* A ticket id in the subject is drawn fainter: the chip below says more about the ticket. */}
                {splitAtTickets(commit.subject, props.tickets).map((piece, position) =>
                    typeof piece === "string" ? (
                        piece
                    ) : (
                        <span key={position} className={styles.ticketId}>
                            {piece.identifier}
                        </span>
                    ),
                )}
            </h2>
            {prose && <p className={styles.body}>{prose}</p>}
            {trailers.length > 0 && <p className={styles.trailers}>{trailers.join("\n")}</p>}
            <p className={styles.byline}>
                {commit.authorName} · <span title={formatDate(commit.authoredAt)}>{formatDay(commit.authoredAt)}</span>{" "}
                · <code className={styles.sha}>{shortSha(commit.sha)}</code>
                <CopyButton text={commit.sha} label="Copy the full SHA" />
                {commit.isMerge && " · Merge commit, shown against its first parent"}
                {props.tickets.map((ticket) => (
                    <span key={ticket.identifier} className={styles.ticket}>
                        <TicketChip ticket={ticket} />
                        {ticket.stage === "beforeReview" && (
                            <MoveTicketButton identifier={ticket.identifier} move="inReview" />
                        )}
                    </span>
                ))}
            </p>
        </header>
    )
}
