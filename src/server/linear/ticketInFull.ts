/** A ticket in full, read and written out as Markdown for a question to Claude. */

import { RateLimitedError } from "../limits"

import { request } from "./api"

const TICKET_IN_FULL_QUERY = `
    query TicketInFull($id: String!) {
        issue(id: $id) {
            identifier
            title
            description
            url
            priorityLabel
            state { name }
            assignee { name }
            labels { nodes { name } }
            parent { identifier title }
            children { nodes { identifier title state { name } } }
            project { name description content }
            comments(first: 50) { nodes { body createdAt user { name } botActor { name } } }
        }
    }
`

/** A ticket with everything a person reads on its page: its text, where it stands, its comments, its project. */
export type TicketInFull = {
    identifier: string
    title: string
    description: string | null
    url: string
    priorityLabel: string
    state: { name: string }
    assignee: { name: string } | null
    labels: { nodes: { name: string }[] }
    parent: { identifier: string; title: string } | null
    children: { nodes: { identifier: string; title: string; state: { name: string } }[] }
    project: { name: string; description: string | null; content: string | null } | null
    comments: {
        nodes: { body: string; createdAt: string; user: { name: string } | null; botActor: { name: string } | null }[]
    }
}

/** A ticket in full, or null when the key cannot see it or the id is not a ticket. Throws when Linear is limited. */
export async function fetchTicketInFull(key: string, identifier: string): Promise<TicketInFull | null> {
    try {
        const data = await request<{ issue: TicketInFull | null }>(key, TICKET_IN_FULL_QUERY, { id: identifier })

        return data.issue
    } catch (error) {
        if (error instanceof RateLimitedError) {
            throw error
        }

        return null
    }
}

/** A ticket in full as Markdown, for Claude to read while it answers a question. */
export function describeTicketInFull(ticket: TicketInFull): string {
    const facts = [
        `Status: ${ticket.state.name}`,
        `Priority: ${ticket.priorityLabel}`,
        ...(ticket.assignee ? [`Assignee: ${ticket.assignee.name}`] : []),
        ...(ticket.labels.nodes.length > 0
            ? [`Labels: ${ticket.labels.nodes.map((label) => label.name).join(", ")}`]
            : []),
        ...(ticket.parent ? [`Parent: ${ticket.parent.identifier} ${ticket.parent.title}`] : []),
        `Link: ${ticket.url}`,
    ]
    const sections = [`# ${ticket.identifier}: ${ticket.title}`, facts.join("\n")]

    sections.push(`## Description\n\n${ticket.description?.trim() || "(none)"}`)
    if (ticket.children.nodes.length > 0) {
        const children = ticket.children.nodes.map(
            (child) => `- ${child.identifier} ${child.title} (${child.state.name})`,
        )
        sections.push(`## Sub-issues\n\n${children.join("\n")}`)
    }
    if (ticket.comments.nodes.length > 0) {
        const comments = [...ticket.comments.nodes]
            .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
            .map((comment) => {
                const author = comment.user?.name ?? comment.botActor?.name ?? "Someone"

                return `### ${author}, ${comment.createdAt.slice(0, 10)}\n\n${comment.body.trim()}`
            })
        sections.push(`## Comments\n\n${comments.join("\n\n")}`)
    }
    if (ticket.project) {
        const about = [ticket.project.description, ticket.project.content].filter((part) => part?.trim()).join("\n\n")
        sections.push(`## Project: ${ticket.project.name}\n\n${about || "(no description)"}`)
    }

    return `${sections.join("\n\n")}\n`
}
