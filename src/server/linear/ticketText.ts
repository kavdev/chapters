/** A ticket's text with its project's, as the writer of a guide is given it. */

import { request } from "./api"

export type LinearTicket = {
    identifier: string
    title: string
    description: string | null
    url: string
    stateName: string
    project: { name: string; description: string | null; content: string | null } | null
}

const TICKET_QUERY = `
    query Ticket($id: String!) {
        issue(id: $id) {
            identifier
            title
            description
            url
            state { name }
            project { name description content }
        }
    }
`

/** A ticket with its project, or null when the key cannot see it or the id is not a ticket. */
export async function fetchTicket(key: string, identifier: string): Promise<LinearTicket | null> {
    try {
        const data = await request<{
            issue: (Omit<LinearTicket, "stateName"> & { state: { name: string } }) | null
        }>(key, TICKET_QUERY, { id: identifier })
        if (!data.issue) {
            return null
        }

        const { state, ...ticket } = data.issue

        return { ...ticket, stateName: state.name }
    } catch {
        // Something that looks like a ticket id but isn't one (UTF-8, SHA-256) ends up here too.
        return null
    }
}
