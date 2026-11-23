/**
 * The schemas of the actions registered for pull requests, and the types inferred from them. The page takes the
 * types from `./action` and never imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

import { ACTION_STAGES } from "./action"

/** An action's name: lowercase words joined by dashes, such as `catch-up`. */
const actionNameSchema = z
    .string()
    .max(40)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "A name is lowercase letters, digits and dashes, such as catch-up.")

/** A repository as GitHub names it, `owner/name`, kept in lowercase since GitHub ignores case there. */
const repositorySchema = z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, "A repository is named as owner/name.")
    .toLowerCase()

/** An action registered with `chapters action add`: a command that a press copies, for a pull request. */
export const registeredActionSchema = z.object({
    name: actionNameSchema,
    /** What the action is called in the menu and on the button. */
    label: z.string().trim().min(1).max(40),
    /** What a press copies, with `{number}`, `{branch}`, `{base}` and `{url}` filled in. */
    command: z.string().trim().min(1).max(500),
    /** The line under the action in the menu. Null for the default, which names the command it copies. */
    description: z.string().trim().min(1).max(300).nullable(),
    stage: z.enum(ACTION_STAGES, { error: "A stage is start, catch-up or land." }).nullable(),
    /** The one repository it is for, or null for every repository. */
    repository: repositorySchema.nullable(),
})
export type RegisteredAction = z.infer<typeof registeredActionSchema>

/** An action as it is named to remove it: its name, and the repository it was registered for, if one. */
export const actionKeySchema = z.object({ name: actionNameSchema, repository: repositorySchema.nullable() })
export type ActionKey = z.infer<typeof actionKeySchema>
