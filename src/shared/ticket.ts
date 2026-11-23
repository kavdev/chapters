import type { Ticket, TicketMove, TicketStage } from "./ticket.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type { ReviewTicket, ReviewTickets, Ticket, TicketMove, TicketStage } from "./ticket.schema"

/** Ticket ids as teams write them in commit messages: a team key, a dash and a number, such as `ENG-4788`. */
const TICKET_PATTERN = /\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/g

/** The ticket ids mentioned in a text, each once, in the order they appear. */
export function ticketIdentifiers(text: string): string[] {
    return [...new Set(text.match(TICKET_PATTERN) ?? [])]
}

/**
 * How a ticket is tied to a commit or a pull request, the strongest tie first:
 *
 * - `closes`: a word that closes the ticket on merge stands before its id, as in `Closes ENG-4785`.
 * - `contributes`: a word that connects without closing does, as in `Part of ENG-4785`.
 * - `related`: `Related to ENG-4785`.
 * - `named`: the id is in the heading, which is a commit's subject or a pull request's title.
 */
const TICKET_LINK_KINDS = ["closes", "contributes", "related", "named"] as const
type TicketLinkKind = (typeof TICKET_LINK_KINDS)[number]

/** One tie between a ticket and a commit or pull request, with the words to show for it, such as "Closes". */
export type TicketLink = { identifier: string; kind: TicketLinkKind; label: string }

/** The words that tie a ticket when they stand in front of its id. They are the words Linear links on. */
const LINK_WORDS: Record<Exclude<TicketLinkKind, "named">, string[]> = {
    closes: [
        "clos(?:e|es|ed|ing)",
        "fix(?:es|ed|ing)?",
        "resolv(?:e|es|ed|ing)",
        "complet(?:e|es|ed|ing)",
        "implement(?:s|ed|ing)?",
    ],
    contributes: ["refs?", "references", "part of", "contributes to", "towards?", "updates"],
    related: ["relate[sd] to"],
}

const ANY_LINK_WORD = Object.values(LINK_WORDS).flat().join("|")

/** A ticket id as it may be written after a linking word: bare, or as a Markdown link. */
const LINKED_ID = String.raw`\[?[A-Z][A-Z0-9]{1,9}-\d{1,6}\]?(?:\([^)\s]*\))?`

/** A linking word, then one id or several: `Closes ENG-1`, `Fixes: ENG-1, ENG-2 and ENG-3`. */
const LINKED_IDS_PATTERN = new RegExp(
    String.raw`\b(${ANY_LINK_WORD}):?[ \t]+(${LINKED_ID}(?:(?:[ \t]*,[ \t]*|[ \t]+(?:and|&)[ \t]+|[ \t]+)${LINKED_ID})*)`,
    "gi",
)

function kindOfWord(word: string): Exclude<TicketLinkKind, "named"> {
    const kinds = ["closes", "contributes", "related"] as const

    return kinds.find((kind) => new RegExp(`^(?:${LINK_WORDS[kind].join("|")})$`, "i").test(word)) ?? "contributes"
}

/** A linking word as it is shown, whatever its case in the text: `PART OF` as "Part of". */
function labelOfWord(word: string): string {
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
}

/** Of several ties to the same ticket, the strongest, in the order the tickets first appear. */
export function strongestLinks(links: readonly TicketLink[]): TicketLink[] {
    const strongest = new Map<string, TicketLink>()
    for (const link of links) {
        const known = strongest.get(link.identifier)
        if (!known || TICKET_LINK_KINDS.indexOf(link.kind) < TICKET_LINK_KINDS.indexOf(known.kind)) {
            strongest.set(link.identifier, link)
        }
    }

    return [...strongest.values()]
}

/**
 * The tickets a commit or a pull request is about, each with how it is tied: every id in its heading (a commit's
 * subject, a pull request's title), and in its body only the ids a linking word introduces. A ticket the body
 * mentions in passing, as in "the dates ENG-4695 will rework", is not one of them.
 *
 * `headingLabel` is what to show for a ticket that is only named in the heading, such as "In the title".
 */
export function ticketLinks(heading: string, body: string, headingLabel: string): TicketLink[] {
    const fromHeading = ticketIdentifiers(heading).map((identifier): TicketLink => ({
        identifier,
        kind: "named",
        label: headingLabel,
    }))
    const fromBody = [...body.matchAll(LINKED_IDS_PATTERN)].flatMap((match) => {
        const word = match[1] ?? ""

        return ticketIdentifiers(match[2] ?? "").map((identifier): TicketLink => ({
            identifier,
            kind: kindOfWord(word),
            label: labelOfWord(word),
        }))
    })

    return strongestLinks([...fromHeading, ...fromBody])
}

/** The ids of the tickets a commit or a pull request is about. See `ticketLinks`. */
export function linkedTicketIdentifiers(heading: string, body: string): string[] {
    return ticketLinks(heading, body, "").map((link) => link.identifier)
}

/**
 * The two states a reviewer moves a ticket to, by the names they have in Linear. A team that has no state of a
 * name can't be moved to it, and its tickets are shown with their status only.
 */
export const REVIEW_STATE_NAMES = { inReview: "In Review", readyToMerge: "Ready to Merge" } as const

/** A workflow state as Linear describes it: its kind, and its place among the states of that kind. */
export type WorkflowState = { id: string; name: string; type: string; position: number }

/** The kinds of state in the order a ticket passes through them. A cancelled ticket is in none of them. */
const STATE_TYPES_IN_ORDER = ["triage", "backlog", "unstarted", "started", "completed"]

/**
 * Where a state stands in a workflow, as two numbers to sort by: its kind, then its place among that kind. A
 * cancelled state comes after all others.
 */
export function rankOfState(state: Pick<WorkflowState, "type" | "position">): [number, number] {
    const kind = STATE_TYPES_IN_ORDER.indexOf(state.type)

    return [kind === -1 ? STATE_TYPES_IN_ORDER.length : kind, state.position]
}

/** Where a ticket in `state` is, seen from the review. See `ticketStageSchema`. */
export function stageOf(state: WorkflowState, teamStates: readonly WorkflowState[]): TicketStage {
    const typeRank = STATE_TYPES_IN_ORDER.indexOf(state.type)
    if (typeRank === -1) {
        return "closed"
    }

    const inReview = teamStates.find((candidate) => candidate.name === REVIEW_STATE_NAMES.inReview)
    if (!inReview) {
        return "unknown"
    }
    if (state.id === inReview.id) {
        return "inReview"
    }

    const inReviewRank = STATE_TYPES_IN_ORDER.indexOf(inReview.type)
    const isEarlier = typeRank < inReviewRank || (typeRank === inReviewRank && state.position < inReview.position)

    return isEarlier ? "beforeReview" : "afterReview"
}

/** Whether a move is one the page offers for a ticket: only forward, and never for a closed ticket. */
export function canMove(ticket: Ticket, move: TicketMove): boolean {
    return move === "inReview"
        ? ticket.stage === "beforeReview"
        : ticket.stage === "beforeReview" || ticket.stage === "inReview"
}
