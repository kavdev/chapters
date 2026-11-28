import type { CommitSummary, ReadyReviewSnapshot } from "../../../shared/review"
import { fileReviewState, type MarkIndex } from "../../../shared/reviewState"
import { canMove, linkedTicketIdentifiers, type Ticket, type TicketMove } from "../../../shared/ticket"

/**
 * The tickets a commit is about, in the order its message names them: the ids in its subject, and the ids its
 * body ties to it with a word such as "Closes". Ids Linear doesn't know are left out.
 */
export function ticketsOfCommit(commit: CommitSummary, tickets: readonly Ticket[]): Ticket[] {
    return linkedTicketIdentifiers(commit.subject, commit.body).flatMap((identifier) => {
        const ticket = tickets.find((candidate) => candidate.identifier === identifier)

        return ticket ? [ticket] : []
    })
}

/** Chapters next to each other that are about the same ticket, or about none. */
type TicketRun = { ticket: Ticket | null; chapters: { commit: CommitSummary; number: number }[] }

/**
 * A review's chapters as runs of neighbours about the same ticket: the first ticket each chapter's message
 * names. The chapters keep their order, so a ticket that comes back later in the review starts a run of its own.
 */
export function runsByTicket(commits: readonly CommitSummary[], tickets: readonly Ticket[]): TicketRun[] {
    const runs: TicketRun[] = []
    for (const [position, commit] of commits.entries()) {
        const ticket = ticketsOfCommit(commit, tickets)[0] ?? null
        const last = runs.at(-1)
        if (last && last.ticket?.identifier === ticket?.identifier) {
            last.chapters.push({ commit, number: position + 1 })
        } else {
            runs.push({ ticket, chapters: [{ commit, number: position + 1 }] })
        }
    }

    return runs
}

/**
 * A review's tickets with those of one relation ("Closes", "Part of") together, in the order each relation first
 * comes, and whether each is the first of its relation. A narrow list shows a relation once, over its tickets.
 */
export function groupedByRelation<Tied extends { relation: string }>(
    tickets: readonly Tied[],
): { ticket: Tied; isFirstOfRelation: boolean }[] {
    const relations = [...new Set(tickets.map((ticket) => ticket.relation))]

    return relations.flatMap((relation) =>
        tickets
            .filter((ticket) => ticket.relation === relation)
            .map((ticket, position) => ({ ticket, isFirstOfRelation: position === 0 })),
    )
}

/**
 * A text cut at the ids of the given tickets: the stretches of plain text as strings, and each id as its ticket.
 * It is how a subject is drawn with its ticket ids set apart from the words around them.
 */
export function splitAtTickets(text: string, tickets: readonly Ticket[]): (string | Ticket)[] {
    if (tickets.length === 0) {
        return [text]
    }

    const byIdentifier = new Map(tickets.map((ticket) => [ticket.identifier, ticket]))
    // Splitting on a group keeps the ids as pieces of their own, between the pieces of text around them.
    const pieces = text.split(new RegExp(`\\b(${[...byIdentifier.keys()].join("|")})\\b`))

    return pieces.filter((piece) => piece !== "").map((piece) => byIdentifier.get(piece) ?? piece)
}

/**
 * The tickets that marking one file as reviewed completes: those the file's commit names, that can still be moved
 * to "Ready to Merge", and whose every chapter has every file reviewed once this file is.
 *
 * It is asked at the moment of marking, so that finishing a ticket is noticed once, when it happens, and not on
 * every later look at the review.
 */
export function ticketsCompletedBy(
    snapshot: ReadyReviewSnapshot,
    tickets: readonly Ticket[],
    markIndex: MarkIndex,
    marked: { commitSha: string; path: string },
): Ticket[] {
    const markedCommit = snapshot.commits.find((commit) => commit.sha === marked.commitSha)
    if (!markedCommit) {
        return []
    }

    const isReviewed = (commit: CommitSummary): boolean =>
        commit.files.every(
            (file) =>
                (commit.sha === marked.commitSha && file.path === marked.path) ||
                fileReviewState(markIndex, file, commit.subject) === "reviewed",
        )

    return ticketsOfCommit(markedCommit, tickets).filter(
        (ticket) =>
            canMove(ticket, "readyToMerge") &&
            snapshot.commits.filter((commit) => ticketsOfCommit(commit, [ticket]).length > 0).every(isReviewed),
    )
}

/** A move the page offers for one ticket, in a dialog of its own. */
export type TicketOffer = { identifier: string; move: TicketMove }

/**
 * The moves that marking one file as reviewed offers, for the tickets the file's commit names: "Ready to Merge" for
 * a ticket the mark completes (see `ticketsCompletedBy`), and "In Review" for one still ahead of it. A ticket in
 * `offeredInReview` was offered "In Review" before and is not offered it again, so "Not now" holds until the page
 * is reloaded.
 */
export function offersOfMark(
    snapshot: ReadyReviewSnapshot,
    tickets: readonly Ticket[],
    markIndex: MarkIndex,
    marked: { commitSha: string; path: string },
    offeredInReview: ReadonlySet<string>,
): TicketOffer[] {
    const markedCommit = snapshot.commits.find((commit) => commit.sha === marked.commitSha)
    if (!markedCommit) {
        return []
    }

    const completed = new Set(
        ticketsCompletedBy(snapshot, tickets, markIndex, marked).map((ticket) => ticket.identifier),
    )

    return ticketsOfCommit(markedCommit, tickets).flatMap((ticket): TicketOffer[] => {
        if (completed.has(ticket.identifier)) {
            return [{ identifier: ticket.identifier, move: "readyToMerge" }]
        }
        if (canMove(ticket, "inReview") && !offeredInReview.has(ticket.identifier)) {
            return [{ identifier: ticket.identifier, move: "inReview" }]
        }

        return []
    })
}
