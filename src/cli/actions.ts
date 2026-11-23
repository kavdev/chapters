/**
 * `chapters action`: the actions a pull request's menu offers beside Approve. Each copies a command, such as an
 * agent's skill, for the user to paste where that agent works on the pull request.
 */

import { parseArgs } from "node:util"

import type { z } from "zod"

import { actionKeySchema, registeredActionSchema, type RegisteredAction } from "../shared/action.schema"

import { createClient, ensureServerRunning, readToken } from "./server"

const ADD_USAGE =
    "Usage: chapters action add <name> --command <text> [--label <text>] [--description <text>] " +
    "[--stage start|catch-up|land] [--repo owner/name]"

/** The flag each field is given by, for an error about it. */
const FLAGS: Record<string, string> = {
    name: "<name>",
    label: "--label",
    command: "--command",
    description: "--description",
    stage: "--stage",
    repository: "--repo",
}

/** What the schema found wrong with the input, named by the flag it came from. */
function problemOf(error: z.ZodError): string {
    return error.issues
        .map((issue) => {
            const field = String(issue.path[0] ?? "")

            return `${FLAGS[field] ?? field}: ${issue.message}`
        })
        .join("\n")
}

/** A label from an action's name when none is given: `catch-up` is "Catch up". */
function labelFromName(name: string): string {
    const words = name.replaceAll("-", " ")

    return words.charAt(0).toUpperCase() + words.slice(1)
}

function describeAction(action: RegisteredAction): string {
    const lines = [
        `${action.name}: "${action.label}", ${action.stage ? `stage ${action.stage}` : "no stage"}, ` +
            `for ${action.repository ?? "every repository"}`,
        `    copies: ${action.command}`,
    ]
    if (action.description) {
        lines.push(`    ${action.description}`)
    }

    return lines.join("\n")
}

async function connect() {
    await ensureServerRunning()

    return createClient(await readToken())
}

async function add(args: string[]): Promise<void> {
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
            command: { type: "string" },
            label: { type: "string" },
            description: { type: "string" },
            stage: { type: "string" },
            repo: { type: "string" },
        },
    })
    const name = positionals[0]
    if (!name || values.command === undefined) {
        throw new Error(ADD_USAGE)
    }

    const input = registeredActionSchema.safeParse({
        name,
        label: values.label ?? labelFromName(name),
        command: values.command,
        description: values.description ?? null,
        stage: values.stage ?? null,
        repository: values.repo ?? null,
    })
    if (!input.success) {
        throw new Error(problemOf(input.error))
    }

    const outcome = await (await connect()).actions.add.mutate(input.data)
    console.log(`${outcome === "added" ? "Registered" : "Replaced"} ${describeAction(input.data)}`)
}

async function remove(args: string[]): Promise<void> {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { repo: { type: "string" } } })
    const key = actionKeySchema.safeParse({ name: positionals[0] ?? "", repository: values.repo ?? null })
    if (!key.success) {
        throw new Error(`${problemOf(key.error)}\nUsage: chapters action remove <name> [--repo owner/name]`)
    }

    const where = key.data.repository ?? "every repository"
    if (await (await connect()).actions.remove.mutate(key.data)) {
        console.log(`Removed ${key.data.name}, for ${where}.`)
    } else {
        throw new Error(`No action ${key.data.name} is registered for ${where}. See: chapters action list`)
    }
}

async function list(): Promise<void> {
    const actions = await (await connect()).actions.list.query()
    if (actions.length === 0) {
        console.log("No actions are registered. Add one with: chapters action add <name> --command <text>")
        return
    }

    console.log(actions.map(describeAction).join("\n"))
}

export async function action(subcommand: string | undefined, args: string[]): Promise<void> {
    switch (subcommand) {
        case "add":
            return add(args)
        case "remove":
            return remove(args)
        case "list":
        case undefined:
            return list()
        default:
            throw new Error(`${ADD_USAGE}\n   or: chapters action list | remove <name> [--repo owner/name]`)
    }
}
