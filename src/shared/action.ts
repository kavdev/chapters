import type { RegisteredAction } from "./action.schema"

// The type inferred from the schema, handed on so that code which validates nothing never imports zod.
export type { RegisteredAction } from "./action.schema"

/**
 * Where an action stands on a pull request's way to landing. The stage decides when the action can be used and
 * when it is the button beside the title:
 *
 * - `start`: always usable, and the button while no file is reviewed and the pull request isn't approved.
 * - `catch-up`: usable while the branch is behind its base or in conflict with it, and the button then.
 * - `land`: usable once the pull request is approved, its checks are green and nothing below it in a stack has
 *   yet to land, and the button once it is approved.
 *
 * An action of no stage is always usable and never the button.
 */
export const ACTION_STAGES = ["start", "catch-up", "land"] as const
export type ActionStage = (typeof ACTION_STAGES)[number]

/** What a command may name, each filled in from the pull request it is copied for. */
type CommandValues = { number: string; branch: string; base: string; url: string }

/** The command with `{number}`, `{branch}`, `{base}` and `{url}` filled in. Other braces stay as they were typed. */
export function fillCommand(command: string, values: CommandValues): string {
    return command.replace(/\{(number|branch|base|url)\}/g, (_match, name: keyof CommandValues) => values[name])
}

/**
 * The actions that apply to a repository, in the order they were registered: those registered for it and those
 * registered for every repository. One registered for the repository stands in for one of the same name
 * registered for all.
 */
export function actionsForRepository(actions: readonly RegisteredAction[], repository: string): RegisteredAction[] {
    const wanted = repository.toLowerCase()
    const own = new Set(actions.filter((action) => action.repository === wanted).map((action) => action.name))

    return actions.filter((action) =>
        action.repository === null ? !own.has(action.name) : action.repository === wanted,
    )
}
