import { registeredActionSchema, type ActionKey, type RegisteredAction } from "../shared/action.schema"

import type { Database } from "./database"
import type { EventBus } from "./events"

const ACTIONS_KEY = "actions"

export type ActionService = ReturnType<typeof createActionService>

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text)
    } catch {
        return null
    }
}

function isSameAction(action: RegisteredAction, key: ActionKey): boolean {
    return action.name === key.name && action.repository === key.repository
}

/**
 * The actions registered for pull requests with `chapters action add`, in the order they were registered. They
 * are this machine's own, kept in the database beside the settings, since each person registers the commands
 * their own agent has.
 */
export function createActionService(database: Database, events: EventBus) {
    /** The stored actions. One that no longer reads as an action, such as one stored by an older version, is left out. */
    async function list(): Promise<RegisteredAction[]> {
        const row = await database.setting.findUnique({ where: { key: ACTIONS_KEY } })
        const stored = parseJson(row?.value ?? "[]")

        return (Array.isArray(stored) ? stored : []).flatMap((entry: unknown) => {
            const parsed = registeredActionSchema.safeParse(entry)

            return parsed.success ? [parsed.data] : []
        })
    }

    async function save(actions: RegisteredAction[]): Promise<void> {
        const value = JSON.stringify(actions)
        await database.setting.upsert({
            where: { key: ACTIONS_KEY },
            create: { key: ACTIONS_KEY, value },
            update: { value },
        })
        events.publish({ type: "actionsChanged" })
    }

    return {
        list,

        /** Registers an action. One of the same name for the same repository is replaced where it stands. */
        async add(action: RegisteredAction): Promise<"added" | "replaced"> {
            const actions = await list()
            const index = actions.findIndex((existing) => isSameAction(existing, action))
            if (index === -1) {
                await save([...actions, action])

                return "added"
            }

            await save(actions.with(index, action))

            return "replaced"
        },

        /** Removes an action, and says whether there was one to remove. */
        async remove(key: ActionKey): Promise<boolean> {
            const actions = await list()
            const kept = actions.filter((action) => !isSameAction(action, key))
            if (kept.length === actions.length) {
                return false
            }

            await save(kept)

            return true
        },
    }
}
