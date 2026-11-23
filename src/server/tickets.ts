import {
    strongestLinks,
    ticketLinks,
    type ReviewTicket,
    type ReviewTickets,
    type Ticket,
    type TicketMove,
    type WorkflowState,
} from "../shared/ticket"

import type { EventBus } from "./events"
import { readLinearKey } from "./linear/api"
import {
    fetchPullRequestTies,
    fetchReviewTicket,
    fetchReviewTickets,
    moveTicket,
    readTeams,
    type LinearTie,
} from "./linear/tickets"
import type { ReviewService } from "./reviews"

/**
 * How long a ticket read from Linear is reused. A page asks about the tickets of its review each minute, so its
 * own next question finds them due again, while another page of the same review asking in between does not.
 */
const TICKET_FRESH_MILLISECONDS = 45_000

/** How long an id Linear gave no ticket for is left alone. Nothing about it is likely to change soon. */
const MISSING_TICKET_FRESH_MILLISECONDS = 10 * 60_000

/**
 * The most ids asked about one at a time after the read of all of them gave no ticket for them. One is a ticket
 * that moved to another team. Many would mean the read of all of them went wrong, and asking each would spend
 * the requests it is there to save.
 */
const MAX_TICKETS_ASKED_ALONE = 10

type TicketReading = { readAt: number; freshFor: number; ticket: Promise<Ticket | null> }

/** How long Linear's own ties of a pull request are reused. They change when its branch or words do. */
const TIES_FRESH_MILLISECONDS = 60_000

/** What to show for a ticket only Linear ties to the pull request, by the kind of tie. */
const TIE_LABELS: Record<LinearTie["kind"], string> = {
    closes: "Closes, per Linear",
    contributes: "Part of, per Linear",
}

/** How long the teams and their states are reused. Teams are added a few times a year. */
const TEAMS_FRESH_MILLISECONDS = 10 * 60_000

export type TicketService = ReturnType<typeof createTicketService>

/**
 * The Linear tickets a review is about: the ones its commits are tied to and, for a pull request, the ones its
 * title and description are tied to (see `linkedTicketIdentifiers`), then any other ticket Linear itself ties
 * to the pull request, as it does from a branch name. It reads where each stands and moves one to "In Review"
 * or "Ready to Merge" on request.
 *
 * The tickets of a review are read together, with one request for each team among them. Read one by one, a
 * review that names a hundred tickets used up Linear's hourly allowance by itself.
 */
export function createTicketService(reviews: ReviewService, events: EventBus) {
    const ticketReadings = new Map<string, TicketReading>()
    let teamsReading: { readAt: number; teams: Promise<Map<string, WorkflowState[]>> } | undefined

    function readTeamsCached(key: string): Promise<Map<string, WorkflowState[]>> {
        if (!teamsReading || Date.now() - teamsReading.readAt > TEAMS_FRESH_MILLISECONDS) {
            const teams = readTeams(key)
            teamsReading = { readAt: Date.now(), teams }
            teams.catch(() => (teamsReading = undefined))
        }

        return teamsReading.teams
    }

    const tieReadings = new Map<string, { readAt: number; ties: Promise<LinearTie[]> }>()

    function readTiesCached(key: string, pullRequestUrl: string): Promise<LinearTie[]> {
        const cached = tieReadings.get(pullRequestUrl)
        if (cached && Date.now() - cached.readAt < TIES_FRESH_MILLISECONDS) {
            return cached.ties
        }

        const ties = fetchPullRequestTies(key, pullRequestUrl)
        tieReadings.set(pullRequestUrl, { readAt: Date.now(), ties })

        return ties
    }

    /**
     * The tickets of some ids, in their order, with null for an id that has none. Those read a moment ago are
     * reused, and all the others are read together.
     */
    function readTicketsCached(
        key: string,
        identifiers: readonly string[],
        teams: ReadonlyMap<string, readonly WorkflowState[]>,
    ): Promise<(Ticket | null)[]> {
        const now = Date.now()
        const isDue = (identifier: string): boolean => {
            const known = ticketReadings.get(identifier)

            return !known || now - known.readAt >= known.freshFor
        }
        const due = [...new Set(identifiers.filter(isDue))]

        if (due.length > 0) {
            const found = fetchReviewTickets(key, due, teams)
            // Counted once all of them are read: how many ids came back with no ticket.
            const missing = found.then((tickets) => due.filter((identifier) => !tickets.has(identifier)).length)

            for (const identifier of due) {
                const reading: TicketReading = {
                    readAt: now,
                    freshFor: TICKET_FRESH_MILLISECONDS,
                    ticket: found.then(async (tickets) => {
                        const ticket = tickets.get(identifier)
                        if (ticket) {
                            return ticket
                        }

                        // A ticket that moved to another team still answers to its old id, but only when
                        // asked for alone.
                        const alone =
                            (await missing) <= MAX_TICKETS_ASKED_ALONE
                                ? await fetchReviewTicket(key, identifier)
                                : null
                        reading.freshFor = alone ? TICKET_FRESH_MILLISECONDS : MISSING_TICKET_FRESH_MILLISECONDS

                        return alone
                    }),
                }
                ticketReadings.set(identifier, reading)
                // A reading that failed is not kept, so the next question asks Linear again.
                reading.ticket.catch(() => {
                    if (ticketReadings.get(identifier) === reading) {
                        ticketReadings.delete(identifier)
                    }
                })
            }
        }

        return Promise.all(identifiers.map((identifier) => ticketReadings.get(identifier)?.ticket ?? null))
    }

    return {
        async list(reviewId: string): Promise<ReviewTickets> {
            const key = await readLinearKey()
            if (!key) {
                return { isConnected: false, tickets: [] }
            }

            const [snapshot, pullRequest, knownTeams] = await Promise.all([
                reviews.snapshot(reviewId),
                // The tickets of the commits are still worth showing when GitHub can't be read.
                reviews.pullRequest(reviewId).catch(() => null),
                readTeamsCached(key),
            ])

            // Much that looks like a ticket id is not one: UTF-8, SHA-256. Only a team's key makes it one.
            const isOfKnownTeam = (identifier: string): boolean => knownTeams.has(identifier.split("-")[0] ?? "")
            const commits = snapshot.status === "ready" ? snapshot.commits : []
            // The pull request's own words come first, so that between two equal ties its wording is the one shown.
            const links = strongestLinks([
                ...ticketLinks(pullRequest?.title ?? "", pullRequest?.body ?? "", "In the title"),
                ...commits.flatMap((commit) => ticketLinks(commit.subject, commit.body, "In a subject")),
            ]).filter((link) => isOfKnownTeam(link.identifier))

            // What the words say comes first and is shown as written. Linear adds the tickets the words don't
            // name, which it ties by the branch name or by a link made by hand.
            const ties = pullRequest ? await readTiesCached(key, pullRequest.url) : []
            const relations = [
                ...links.map((link) => ({ identifier: link.identifier, label: link.label })),
                ...ties
                    .filter((tie) => !links.some((link) => link.identifier === tie.identifier))
                    .map((tie) => ({ identifier: tie.identifier, label: TIE_LABELS[tie.kind] })),
            ]

            const read = await readTicketsCached(
                key,
                relations.map((relation) => relation.identifier),
                knownTeams,
            )
            const tickets = relations.flatMap((relation, position): ReviewTicket[] => {
                const ticket = read[position]

                return ticket ? [{ ...ticket, relation: relation.label }] : []
            })

            return { isConnected: true, tickets }
        },

        /** Moves a ticket to its team's "In Review" or "Ready to Merge" state, and tells the open pages. */
        async move(identifier: string, move: TicketMove): Promise<Ticket> {
            const key = await readLinearKey()
            if (!key) {
                throw new Error("Linear is not connected. Run `chapters linear login`.")
            }

            const ticket = await moveTicket(key, identifier, move)
            ticketReadings.set(identifier, {
                readAt: Date.now(),
                freshFor: TICKET_FRESH_MILLISECONDS,
                ticket: Promise.resolve(ticket),
            })
            events.publish({ type: "ticketsChanged" })

            return ticket
        },
    }
}
