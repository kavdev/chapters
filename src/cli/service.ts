import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

import { projectRoot } from "../server/paths"

const run = promisify(execFile)

const UNIT_NAME = "chapters.service"
const unitFile = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "systemd", "user", UNIT_NAME)

/** Whether the server is set up as a systemd user service on this machine. */
export function isServiceInstalled(): boolean {
    return existsSync(unitFile)
}

function systemctl(...args: string[]): Promise<{ stdout: string; stderr: string }> {
    return run("systemctl", ["--user", ...args])
}

/** Quotes a value for a systemd unit file, where `%` starts a specifier and `"` ends the value. */
function unitValue(text: string): string {
    return `"${text.replaceAll("%", "%%").replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

/**
 * The unit that runs the server. It records the whole PATH of the shell that installs it, because the server
 * runs git, gh and claude, and a systemd service otherwise starts with a bare PATH that has none of them. Under
 * WSL that includes the Windows folders: git may be set up to use the Windows SSH client (`ssh.exe`) for its
 * keys, and a fetch fails without it.
 */
function unitText(): string {
    const tsxCli = createRequire(import.meta.url).resolve("tsx/cli")
    const path = process.env.PATH ?? ""
    // WSL_DISTRO_NAME is how VS Code's `code` command knows it runs under WSL. Without it, it hangs.
    const passedThrough = ["CHAPTERS_PORT", "CHAPTERS_DATA_DIR", "CHAPTERS_EDITOR", "XDG_DATA_HOME", "WSL_DISTRO_NAME"]
        .filter((name) => process.env[name])
        .map((name) => `Environment=${unitValue(`${name}=${process.env[name]}`)}`)

    return [
        "[Unit]",
        "Description=Chapters code review server",
        "",
        "[Service]",
        `WorkingDirectory=${projectRoot}`,
        `ExecStart=${process.execPath} ${tsxCli} ${join(projectRoot, "src", "server", "main.ts")}`,
        `Environment=${unitValue(`PATH=${path}`)}`,
        ...passedThrough,
        "Restart=on-failure",
        "RestartSec=2",
        "",
        "[Install]",
        "WantedBy=default.target",
        "",
    ].join("\n")
}

/**
 * Sets the server up as a systemd user service and starts it. The service belongs to the user's session, not to
 * the terminal or agent thread that ran this command, so it keeps running when they close, and it starts again
 * by itself after a crash or a restart of the machine.
 */
export async function installService(): Promise<void> {
    await mkdir(join(unitFile, ".."), { recursive: true })
    await writeFile(unitFile, unitText())
    await systemctl("daemon-reload")
    await systemctl("enable", "--now", UNIT_NAME)
    // Pick up a rewritten unit, or code changed since the service last started.
    await systemctl("restart", UNIT_NAME)
}

export async function uninstallService(): Promise<void> {
    if (!isServiceInstalled()) {
        return
    }

    await systemctl("disable", "--now", UNIT_NAME).catch(() => undefined)
    await rm(unitFile, { force: true })
    await systemctl("daemon-reload")
}

export function startService(): Promise<unknown> {
    return systemctl("start", UNIT_NAME)
}

export function stopService(): Promise<unknown> {
    return systemctl("stop", UNIT_NAME)
}

export function restartService(): Promise<unknown> {
    return systemctl("restart", UNIT_NAME)
}

export const serviceUnitFile = unitFile
