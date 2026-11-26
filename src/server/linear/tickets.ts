/**
 * The tickets of a review: where each stands in its team's workflow, which ones Linear ties to a pull request,
 * and moving one to another state.
 */

import { REVIEW_STATE_NAMES, stageOf, type Ticket, type TicketMove, type WorkflowState } from "../../shared/ticket"

import { RateLimitedError } from "../limits"

import { request } from "./api"

/**
 * The teams the key can see, by their key, such as `ENG`, each with its workflow states. Only an id that starts
 * with a team's key can be a ticket, and where a ticket stands is read against its team's states.
 */
export async function readTeams(key: string): Promise<Map<string, WorkflowState[]>> {
    const data = await request<{ teams: { nodes: { key: string; states: { nodes: WorkflowState[] } }[] } }>(
        key,
        "query { teams { nodes { key states { nodes { id name type position } } } } }",
        {},
    )

    return new Map(data.teams.nodes.map((team) => [team.key, team.states.nodes]))
}

const REVIEW_TICKET_QUERY = `
    query ReviewTicket($id: String!) {
        issue(id: $id) {
            id
            identifier
            title
            url
            state { id name type position color }
            team { states { nodes { id name type position color } } }
        }
    }
`

type RawReviewTicket = {
    id: string
    identifier: string
    title: string
    url: string
    state: WorkflowState & { color: string }
    // The states come with their color so that a moved ticket is shown in its new state's color.
    team: { states: { nodes: (WorkflowState & { color: string })[] } }
}

function toTicket(raw: RawReviewTicket): Ticket {
    return {
        identifier: raw.identifier,
        title: raw.title,
        url: raw.url,
        stateName: raw.state.name,
        stateColor: raw.state.color,
        stage: stageOf(raw.state, raw.team.states.nodes),
    }
}

async function fetchRawReviewTicket(key: string, identifier: string): Promise<RawReviewTicket | null> {
    const data = await request<{ issue: RawReviewTicket | null }>(key, REVIEW_TICKET_QUERY, { id: identifier })

    return data.issue
}

/** A ticket with where it stands for the review, or null when the key cannot see it. */
export async function fetchReviewTicket(key: string, identifier: string): Promise<Ticket | null> {
    try {
        const raw = await fetchRawReviewTicket(key, identifier)

        return raw ? toTicket(raw) : null
    } catch (error) {
        // Linear answers an id it has no ticket for with an error. A reached limit is not that.
        if (error instanceof RateLimitedError) {
            throw error
        }

        return null
    }
}

/** The most pages of 250 tickets read for one team. */
const MAX_TICKET_PAGES = 4

/** Ticket ids by the key of their team, each team with the numbers of its ids: `ENG` with 4785 and 4806. */
export function numbersByTeam(identifiers: readonly string[]): Map<string, number[]> {
    const numbers = new Map<string, number[]>()
    for (const identifier of identifiers) {
        const [, team, number] = /^([A-Za-z0-9]+)-(\d+)$/.exec(identifier) ?? []
        if (team && number) {
            numbers.set(team, [...(numbers.get(team) ?? []), Number(number)])
        }
    }

    return numbers
}

/**
 * Reads `fields` of the tickets of some ids, with one request for each team among them instead of one for each
 * ticket. `fields` must include `identifier`. An id Linear gives no ticket for is left out: the key can't see
 * it, there is none, or the ticket has moved to another team and answers to this id only when asked for alone.
 */
export async function readTicketsOfIds<Node extends { identifier: string }>(
    key: string,
    identifiers: readonly string[],
    fields: string,
): Promise<Node[]> {
    type Listed = { issues: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] } }

    const wanted = new Set(identifiers)
    const query = `
        query TicketsOfIds($filter: IssueFilter!, $after: String) {
            issues(first: 250, after: $after, filter: $filter) {
                pageInfo { hasNextPage endCursor }
                nodes { ${fields} }
            }
        }
    `

    const perTeam = await Promise.all(
        [...numbersByTeam(identifiers)].map(async ([team, numbers]) => {
            // A team's key with the numbers, and nothing joined with "or": Linear was seen to ignore a filter
            // whose alternatives each name a team and numbers, and answer with every ticket there is.
            const filter = { team: { key: { eq: team } }, number: { in: numbers } }
            const nodes: Node[] = []
            let after: string | null = null

            for (let page = 0; page < MAX_TICKET_PAGES; page += 1) {
                const data: Listed = await request(key, query, { filter, after })
                nodes.push(...data.issues.nodes)

                after = data.issues.pageInfo.endCursor
                if (!data.issues.pageInfo.hasNextPage) {
                    break
                }
            }

            return nodes
        }),
    )

    // Only what was asked for is kept, whatever Linear makes of the filter.
    return perTeam.flat().filter((node) => wanted.has(node.identifier))
}

/**
 * The tickets of some ids, each with where it stands for the review, read together (see `readTicketsOfIds`).
 *
 * `teams` is what `readTeams` gave: the states of each team, by its key.
 */
export async function fetchReviewTickets(
    key: string,
    identifiers: readonly string[],
    teams: ReadonlyMap<string, readonly WorkflowState[]>,
): Promise<Map<string, Ticket>> {
    type Listed = { identifier: string; title: string; url: string; state: WorkflowState & { color: string } }

    const listed = await readTicketsOfIds<Listed>(
        key,
        identifiers,
        "identifier title url state { id name type position color }",
    )

    return new Map(
        listed.map((raw) => [
            raw.identifier,
            {
                identifier: raw.identifier,
                title: raw.title,
                url: raw.url,
                stateName: raw.state.name,
                stateColor: raw.state.color,
                stage: stageOf(raw.state, teams.get(raw.identifier.split("-")[0] ?? "") ?? []),
            },
        ]),
    )
}

const PULL_REQUEST_TICKETS_QUERY = `
    query PullRequestTickets($url: String!) {
        attachmentsForURL(url: $url) {
            nodes { sourceType metadata issue { identifier } }
        }
    }
`

/** How Linear ties a ticket to a pull request, for the two kinds that mean the work is the ticket's. */
export type LinearTie = { identifier: string; kind: "closes" | "contributes" }

/**
 * The tickets Linear itself ties to a pull request, each with the kind of tie. Linear makes a tie from the
 * pull request's words and also from its branch name, which nothing in the pull request's text shows. Its third
 * kind, a plain link, is a mention and is left out. Empty when Linear can't be read.
 */
export async function fetchPullRequestTies(key: string, pullRequestUrl: string): Promise<LinearTie[]> {
    try {
        const data = await request<{
            attachmentsForURL: {
                nodes: {
                    sourceType: string | null
                    metadata: Record<string, unknown> | null
                    issue: { identifier: string } | null
                }[]
            }
        }>(key, PULL_REQUEST_TICKETS_QUERY, { url: pullRequestUrl })

        return data.attachmentsForURL.nodes.flatMap((attachment): LinearTie[] => {
            const kind = attachment.metadata?.linkKind
            const isTie = attachment.sourceType === "github" && (kind === "closes" || kind === "contributes")

            return isTie && attachment.issue ? [{ identifier: attachment.issue.identifier, kind }] : []
        })
    } catch {
        return []
    }
}

const MOVE_TICKET_MUTATION = `
    mutation MoveTicket($id: String!, $stateId: String!) {
        issueUpdate(id: $id, input: { stateId: $stateId }) {
            success
        }
    }
`

/**
 * Moves a ticket to its team's "In Review" or "Ready to Merge" state and returns it as it is afterwards. The
 * state is looked up by name in the ticket's own team at that moment, since each team has its own states.
 */
export async function moveTicket(key: string, identifier: string, move: TicketMove): Promise<Ticket> {
    const raw = await fetchRawReviewTicket(key, identifier)
    if (!raw) {
        throw new Error(`Linear has no ticket ${identifier} that this key can see.`)
    }

    const stateName = REVIEW_STATE_NAMES[move]
    const target = raw.team.states.nodes.find((state) => state.name === stateName)
    if (!target) {
        throw new Error(`The team of ${identifier} has no "${stateName}" state.`)
    }

    await request<{ issueUpdate: { success: boolean } }>(key, MOVE_TICKET_MUTATION, { id: raw.id, stateId: target.id })

    return toTicket({ ...raw, state: target })
}
