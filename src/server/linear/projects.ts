/**
 * Linear's projects: which projects some tickets belong to, and a project as the page shows it, with its icon,
 * its tickets and the pull requests tied to each.
 */

import type { Project, ProjectIcon, ProjectPullRequest, ProjectTicket } from "../../shared/project"
import { rankOfState, stageOf, type WorkflowState } from "../../shared/ticket"

import { request } from "./api"
// Every emoji by the short names Slack and Linear know it by ("rocket", "spiral_note_pad"), made from the
// `short_names` of https://github.com/iamcal/emoji-data (emoji.json).
import emojiShortNames from "./emojiShortNames.json"
import { readTicketsOfIds } from "./tickets"

const EMOJI_BY_SHORT_NAME: Readonly<Record<string, string | undefined>> = emojiShortNames

/** Where Linear keeps uploaded files. They are read with the key; nothing else is sent it. */
const LINEAR_UPLOADS_HOST = "uploads.linear.app"

const MAX_CUSTOM_EMOJI_BYTES = 300_000

/** The pictures of the workspace's own emoji that were read, by name, as `data:` addresses. */
const customEmoji = new Map<string, Promise<string | null>>()

/** The picture of an emoji the workspace uploaded, as a `data:` address. Null when there is none of that name. */
async function readCustomEmoji(key: string, name: string): Promise<string | null> {
    const data = await request<{ emojis: { nodes: { name: string; url: string }[] } }>(
        key,
        "query { emojis(first: 250) { nodes { name url } } }",
        {},
    )
    const found = data.emojis.nodes.find((emoji) => emoji.name === name)
    const address = found && URL.canParse(found.url) ? new URL(found.url) : null
    if (!address || address.protocol !== "https:") {
        return null
    }

    const answer = await fetch(address, {
        headers: address.host === LINEAR_UPLOADS_HOST ? { Authorization: key } : {},
        signal: AbortSignal.timeout(15_000),
    })
    const type = answer.headers.get("content-type")?.split(";")[0]?.trim() ?? ""
    if (!answer.ok || !/^image\/(png|jpeg|gif|webp)$/.test(type)) {
        return null
    }

    const picture = Buffer.from(await answer.arrayBuffer())

    return picture.length <= MAX_CUSTOM_EMOJI_BYTES ? `data:${type};base64,${picture.toString("base64")}` : null
}

/**
 * A project's icon, from the one field Linear writes all three kinds into: an emoji as its short name between
 * colons (":rocket:"), an emoji of the workspace's own the same way (":company-logo:"), and one of Linear's
 * drawn icons as a bare name ("Joystick").
 */
async function iconOf(key: string, icon: string | null): Promise<ProjectIcon | null> {
    if (!icon) {
        return null
    }

    const shortName = /^:([^:]+):$/.exec(icon)?.[1]
    if (shortName === undefined) {
        // A bare word is one of Linear's icons. Anything else is an emoji written as itself.
        return /^[A-Za-z0-9]+$/.test(icon) ? { kind: "named", name: icon } : { kind: "emoji", emoji: icon }
    }

    const emoji = EMOJI_BY_SHORT_NAME[shortName]
    if (emoji) {
        return { kind: "emoji", emoji }
    }

    let picture = customEmoji.get(shortName)
    if (!picture) {
        picture = readCustomEmoji(key, shortName).catch(() => null)
        customEmoji.set(shortName, picture)
    }
    const url = await picture
    if (url === null) {
        // Not kept, so that a picture that could not be read this time is asked for again.
        customEmoji.delete(shortName)
    }

    return url === null ? null : { kind: "image", url }
}

/** The workflow states of every team the key can see, by team id. A ticket's stage is read against its team's. */
export async function readTeamStates(key: string): Promise<Map<string, WorkflowState[]>> {
    const data = await request<{ teams: { nodes: { id: string; states: { nodes: WorkflowState[] } }[] } }>(
        key,
        "query { teams { nodes { id states { nodes { id name type position } } } } }",
        {},
    )

    return new Map(data.teams.nodes.map((team) => [team.id, team.states.nodes]))
}

/**
 * The ids of the projects that some tickets belong to, read together. A ticket in no project, and one the key
 * can't see, adds nothing.
 */
export async function fetchProjectIdsOfTickets(key: string, identifiers: readonly string[]): Promise<string[]> {
    const listed = await readTicketsOfIds<{ identifier: string; project: { id: string } | null }>(
        key,
        identifiers,
        "identifier project { id }",
    )

    return [...new Set(listed.flatMap((ticket) => (ticket.project ? [ticket.project.id] : [])))]
}

const PROJECT_QUERY = `
    query Project($id: String!, $after: String) {
        project(id: $id) {
            id
            name
            url
            icon
            color
            projectMilestones { nodes { id name sortOrder } }
            issues(first: 100, after: $after) {
                pageInfo { hasNextPage endCursor }
                nodes {
                    identifier
                    title
                    url
                    state { id name type position color }
                    team { id }
                    projectMilestone { id }
                    assignee { displayName avatarUrl }
                    attachments { nodes { sourceType url metadata } }
                }
            }
        }
    }
`

type RawProjectIssue = {
    identifier: string
    title: string
    url: string
    state: WorkflowState & { color: string }
    team: { id: string }
    projectMilestone: { id: string } | null
    assignee: { displayName: string; avatarUrl: string | null } | null
    attachments: { nodes: { sourceType: string | null; url: string; metadata: Record<string, unknown> | null }[] }
}

type RawProject = {
    id: string
    name: string
    url: string
    icon: string | null
    color: string | null
    projectMilestones: { nodes: { id: string; name: string; sortOrder: number }[] }
    issues: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: RawProjectIssue[] }
}

/** The most pages of a hundred tickets read for one project. */
const MAX_PROJECT_PAGES = 10

const PULL_REQUEST_URL = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/

/** How soon a pull request matters to a reviewer: one still open first, then a merged one, then a closed one. */
function standingOf(pullRequest: ProjectPullRequest): number {
    if (pullRequest.state === "open" || pullRequest.state === "draft") {
        return 0
    }

    return pullRequest.state === "merged" ? 1 : 2
}

/** The pull requests among a ticket's attachments, the open ones first and the newest first among equals. */
function pullRequestsOf(
    attachments: readonly { sourceType: string | null; url: string; metadata: Record<string, unknown> | null }[],
): ProjectPullRequest[] {
    const pullRequests = attachments.flatMap((attachment): ProjectPullRequest[] => {
        const match = attachment.sourceType === "github" ? PULL_REQUEST_URL.exec(attachment.url) : null
        if (!match) {
            return []
        }

        const { status, draft } = attachment.metadata ?? {}
        const isOpen = status !== "merged" && status !== "closed"
        const state = isOpen ? (draft === true ? "draft" : "open") : status === "merged" ? "merged" : "closed"

        return [{ number: Number(match[2]), url: attachment.url, repository: match[1] ?? "", state }]
    })

    return pullRequests.sort((left, right) => standingOf(left) - standingOf(right) || right.number - left.number)
}

/** A project with all of its tickets, each with where it stands and its pull requests. Null when it can't be seen. */
export async function fetchProject(
    key: string,
    projectId: string,
    teamStates: ReadonlyMap<string, readonly WorkflowState[]>,
): Promise<Project | null> {
    let project: RawProject | null = null
    const issues: RawProjectIssue[] = []
    let after: string | null = null

    for (let page = 0; page < MAX_PROJECT_PAGES; page += 1) {
        const data: { project: RawProject | null } = await request(key, PROJECT_QUERY, { id: projectId, after })
        if (!data.project) {
            return null
        }

        project = data.project
        issues.push(...data.project.issues.nodes)
        after = data.project.issues.pageInfo.endCursor
        if (!data.project.issues.pageInfo.hasNextPage) {
            break
        }
    }
    if (!project) {
        return null
    }

    const tickets = issues.map((issue): ProjectTicket => ({
        identifier: issue.identifier,
        title: issue.title,
        url: issue.url,
        stateName: issue.state.name,
        stateColor: issue.state.color,
        stateRank: rankOfState(issue.state),
        stage: stageOf(issue.state, teamStates.get(issue.team.id) ?? []),
        milestoneId: issue.projectMilestone?.id ?? null,
        assignee: issue.assignee ? { name: issue.assignee.displayName, avatarUrl: issue.assignee.avatarUrl } : null,
        pullRequests: pullRequestsOf(issue.attachments.nodes),
    }))
    return {
        id: project.id,
        name: project.name,
        url: project.url,
        color: project.color,
        icon: await iconOf(key, project.icon),
        milestones: project.projectMilestones.nodes,
        tickets,
    }
}
