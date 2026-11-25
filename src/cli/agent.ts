import { lstat, mkdir, readlink, symlink, unlink } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

import { projectRoot } from "../server/paths"

/** The skill this checkout ships: what a coding agent needs to know to open a review and hand over its link. */
const skillSource = join(projectRoot, "skills", "chapters")

/** Where Claude Code looks for a user's skills. */
function claudeSkillsDirectory(): string {
    return join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "skills")
}

async function linkTarget(path: string): Promise<string | null> {
    try {
        return (await lstat(path)).isSymbolicLink() ? await readlink(path) : null
    } catch {
        return null
    }
}

async function exists(path: string): Promise<boolean> {
    try {
        await lstat(path)

        return true
    } catch {
        return false
    }
}

/**
 * Gives Claude Code the `/chapters` skill by linking this checkout's skill folder into the user's skills. It is
 * a link, not a copy, so the skill follows the checkout as it is updated. Something else already at that path
 * is left alone.
 */
export async function installAgentSkill(): Promise<string> {
    const destination = join(claudeSkillsDirectory(), "chapters")

    if ((await linkTarget(destination)) === skillSource) {
        return `The /chapters skill is already installed at ${destination}.`
    }
    if (await exists(destination)) {
        throw new Error(`${destination} already exists and is not this checkout's skill. Move it away first.`)
    }

    await mkdir(claudeSkillsDirectory(), { recursive: true })
    await symlink(skillSource, destination, "dir")

    return `Installed the /chapters skill for Claude Code: ${destination} -> ${skillSource}`
}

/** Takes the skill link away again. Anything at that path that isn't this checkout's link is left alone. */
export async function uninstallAgentSkill(): Promise<string> {
    const destination = join(claudeSkillsDirectory(), "chapters")

    if ((await linkTarget(destination)) !== skillSource) {
        return `There is no /chapters skill from this checkout at ${destination}.`
    }

    await unlink(destination)

    return `Removed the /chapters skill link at ${destination}.`
}
