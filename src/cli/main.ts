import { existsSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"

import { signInLink } from "../server/browserAccess"
import { serverLogFile, webBuildDirectory } from "../server/paths"
import { ROOT_BASE } from "../shared/review"

import {
    createClient,
    ensureServerRunning,
    linkUrl,
    OTHER_PROGRAM_MESSAGE,
    readServerPid,
    readToken,
    serverState,
} from "./server"

const USAGE = `Usage:
  chapters open [target] [--base <ref> | --root] [--title <text>]
      Open a review and print the link to it.
      target: a branch, or BASE..HEAD. Default: the current branch.
      --base: what to compare with. Default: the remote's default branch.
      --root: start at the repository's first commit, to review a default branch itself.
  chapters start     Start the server in the background if it isn't running.
  chapters restart   Restart it, to pick up a rebuilt page or changed server code.
  chapters stop      Stop the background server.
  chapters status    Say whether the server is running.
  chapters serve     Run the server in this terminal instead.
`

async function open(args: string[]): Promise<void> {
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
            base: { type: "string" },
            root: { type: "boolean" },
            title: { type: "string" },
        },
    })

    if (!existsSync(join(webBuildDirectory, ".vite", "manifest.json"))) {
        throw new Error('The page has not been built yet. Run "npm run build" in the Chapters checkout first.')
    }

    await ensureServerRunning()
    const token = await readToken()
    const review = await createClient(token).reviews.open.mutate({
        directory: process.cwd(),
        target: positionals[0],
        base: values.root ? ROOT_BASE : values.base,
        title: values.title,
    })
    const link = signInLink(linkUrl, token, `review=${review.id}`)

    console.log(`Review:  ${review.title}`)
    console.log(`Open:    ${link}`)
    console.log("")
    console.log(
        "Open is the link to the review, for a browser on this machine. Opened within a day, it lets that browser in.",
    )
}

async function status(): Promise<void> {
    const state = await serverState()
    if (state === "running") {
        console.log(`Chapters is running at ${linkUrl} (pid ${(await readServerPid()) ?? "unknown"}).`)
    } else if (state === "other") {
        console.log(OTHER_PROGRAM_MESSAGE)
    } else {
        console.log(`Chapters is not running. Its log is at ${serverLogFile()}.`)
    }
}

async function restart(): Promise<void> {
    await stop()
    // Give the old process a moment to release the port.
    await new Promise((resolve) => setTimeout(resolve, 500))

    await ensureServerRunning()
    console.log(`Chapters is running at ${linkUrl}.`)
}

async function stop(): Promise<void> {
    // The process the server wrote down is stopped while anything answers, since a server from before an update
    // can't answer the challenge.
    const pid = await readServerPid()
    if (pid === null || (await serverState()) === "stopped") {
        console.log("Chapters is not running.")
        return
    }

    process.kill(pid, "SIGTERM")
    console.log(`Stopped the Chapters server (pid ${pid}).`)
}

async function main(): Promise<void> {
    const [command, ...args] = process.argv.slice(2)

    switch (command) {
        case "open":
            return open(args)
        case "serve":
            await import("../server/main")
            return
        case "start":
            await ensureServerRunning()
            return status()
        case "restart":
            return restart()
        case "status":
            return status()
        case "stop":
            return stop()
        default:
            console.log(USAGE)
            process.exitCode = command === undefined || command === "help" || command === "--help" ? 0 : 1
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
})
