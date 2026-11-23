import { DEFAULT_SETTINGS, type Settings, type SettingsPatch } from "../shared/review"
import { readStoredSettings } from "../shared/review.schema"

import type { Database } from "./database"
import type { EventBus } from "./events"

const SETTINGS_KEY = "settings"

export type SettingsService = ReturnType<typeof createSettingsService>

/** The preferences that apply to every review, such as the diff layout. */
export function createSettingsService(database: Database, events: EventBus) {
    /** The stored settings over the defaults, so a setting added later has a value in an older database. */
    async function read(): Promise<Settings> {
        const row = await database.setting.findUnique({ where: { key: SETTINGS_KEY } })
        if (!row) {
            return DEFAULT_SETTINGS
        }

        try {
            return { ...DEFAULT_SETTINGS, ...readStoredSettings(JSON.parse(row.value)) }
        } catch {
            return DEFAULT_SETTINGS
        }
    }

    return {
        read,

        async update(changes: SettingsPatch): Promise<Settings> {
            const settings = { ...(await read()), ...changes }
            const value = JSON.stringify(settings)

            await database.setting.upsert({
                where: { key: SETTINGS_KEY },
                create: { key: SETTINGS_KEY, value },
                update: { value },
            })
            events.publish({ type: "settingsChanged" })

            return settings
        },
    }
}
