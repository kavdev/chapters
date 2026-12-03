import { existsSync } from "node:fs"
import { mkdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { parseArgs } from "node:util"

import { signInLink } from "../server/browserAccess"
import { linearAccountName, readLinearKey, removeLinearKey, saveLinearKey } from "../server/linear/api"
import { dataDirectory, serverLogFile, webBuildDirectory } from "../server/paths"
import { hubMachineUrl, readTunnelSettings } from "../server/tunnel"
import { ROOT_BASE } from "../shared/review"

import { action } from "./actions"
import { installAgentSkill, uninstallAgentSkill } from "./agent"
import {
    createClient,
    ensureServerRunning,
    linkUrl,
    OTHER_PROGRAM_MESSAGE,
    readServerPid,
    readToken,
    serverState,
} from "./server"
import { screens } from "./screens"
import {
    installService,
    isServiceInstalled,
    restartService,
    serviceUnitFile,
    stopService,
    uninstallService,
} from "./service"
import { tunnel } from "./tunnel"
import { webPagesHook } from "./webPages"

const USAGE = `Usage:
  chapters open [target] [--base <ref> | --root] [--title <text>]
      Open a review and print the link to it.
      target: a pull request (6970 or #6970), a branch, or BASE..HEAD. Default: the current branch.
      --base: what to compare with. Default: the remote's default branch.
      --root: start at the repository's first commit, to review a default branch itself.
  chapters note reply <note id> [--body-file <path>]
      Answer a review note where the reader sees it: under the note, in the diff. The answer is Markdown, read
      from the file or from standard input. The note's id comes with the notes, in brackets after each one.
  chapters start     Start the server in the background if it isn't running.
  chapters restart   Restart it, to pick up a rebuilt page or changed server code.
  chapters stop      Stop the background server.
  chapters status    Say whether the server is running.
  chapters serve     Run the server in this terminal instead.
  chapters agent install | uninstall
      Give Claude Code the /chapters skill, so an agent can open a review and hand over its link.
  chapters screens recipe
      Say where the screens recipe of the repository you are in goes, and whether one is there.
  chapters screens check [--path <path>]
      Try that recipe without Claude: start the app at the checked-out commit and at its parent, sign in, take a
      screenshot of one page on each side (the recipe's ready path, or --path), and clean up. It says which step
      failed, with the end of the app's log.
  chapters action add <name> --command <text> [--label <text>] [--description <text>]
                             [--stage start|catch-up|land] [--repo owner/name]
      Offer an action in a pull request's menu. A press copies the command, with {number}, {branch}, {base} and
      {url} filled in. The stage says when it can be used and when it is the button: start while no file is
      reviewed, catch-up while the branch is behind its base, land once it is approved. --repo keeps it to one
      repository. The same name again replaces it.
  chapters action list | remove <name> [--repo owner/name]
      List the registered actions, or remove one.
  chapters linear login [--key-file <path>] | status | logout
      Connect Linear with a personal API key, read from the file or from standard input, so guides can read
      a commit's ticket.
  chapters service install | uninstall
      Keep the server running as a systemd user service, so it outlives the terminal or agent thread that
      started it and comes back after a crash or a reboot.
  chapters tunnel [--hub <address>] [--name <machine>] [--email <address>] [--cloudflared <path>]
      Optional. Link this machine to the hub, so its reviews open from your phone at <hub>/<machine>/. It makes the
      machine's Cloudflare tunnel and VPC service with the cf command, runs cloudflared beside the service, and
      deploys the hub again. --hub is needed the first time. --name defaults to the machine's hostname.
  chapters tunnel status | remove
      Say how the link stands, or undo it: the tunnel, the VPC service, and the machine's place on the hub.
  chapters tunnel deploy [--hub <address>]
      Deploy the hub again from this checkout, after a change to its code. The machine's tunnel, cloudflared and
      server are left as they are.
  chapters tunnel login [--no-browser] | logout
      Sign in to Cloudflare for the commands above, with a link and a code to approve on any device, and out.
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
    const tunnel = await readTunnelSettings()

    console.log(`Review:  ${review.title}`)
    console.log(`Open:    ${link}`)
    if (tunnel) {
        console.log(`Away:    ${hubMachineUrl(tunnel)}/#review=${review.id}`)
    }
    console.log("")
    console.log(
        "Open is the link to the review, for a browser on this machine. Opened within a day, it lets that browser in.",
    )
    if (tunnel) {
        console.log("Away is the same review through the hub, for your phone or any other browser you sign in on.")
    }
}

/** Puts an agent's answer under a note it was sent, and prints the link to it. */
async function note(action: string | undefined, args: string[]): Promise<void> {
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: { "body-file": { type: "string" } },
    })
    const noteId = positionals[0]
    if (action !== "reply" || !noteId) {
        throw new Error(
            "Usage: chapters note reply <note id> [--body-file <path>], with the answer on standard input.",
        )
    }

    const body = (await readFile(values["body-file"] ?? "/dev/stdin", "utf8")).trim()
    if (!body) {
        throw new Error("No answer was given. Pass --body-file <path> or pipe the answer in.")
    }

    await ensureServerRunning()
    const token = await readToken()
    const { reviewId } = await createClient(token).notes.reply.mutate({ noteId, author: "agent", body })

    console.log("Replied under the note. The reader sees it there now.")
    if (reviewId) {
        console.log(`Open:    ${signInLink(linkUrl, token, `review=${reviewId}&note=${noteId}`)}`)
        const tunnel = await readTunnelSettings()
        if (tunnel) {
            console.log(`Away:    ${hubMachineUrl(tunnel)}/#review=${reviewId}&note=${noteId}`)
        }
    }
}

/**
 * Looks something up for Claude while it answers a question in a review. Not for people: the command beside the
 * code that Claude is given runs this, with the review it belongs to.
 */
async function lookup(args: string[]): Promise<void> {
    const reviewAt = args.indexOf("--review")
    const reviewId = reviewAt >= 0 ? args[reviewAt + 1] : undefined
    if (!reviewId) {
        throw new Error("This command is run by the lookup script of a question, which names the review.")
    }

    const rest = args.filter((_argument, position) => position !== reviewAt && position !== reviewAt + 1)
    await ensureServerRunning()
    console.log(await createClient(await readToken()).lookups.run.query({ reviewId, args: rest }))
}

async function status(): Promise<void> {
    const managedBy = isServiceInstalled() ? "as a systemd user service" : "as a background process"

    const state = await serverState()
    if (state === "running") {
        console.log(`Chapters is running at ${linkUrl} ${managedBy} (pid ${(await readServerPid()) ?? "unknown"}).`)
    } else if (state === "other") {
        console.log(OTHER_PROGRAM_MESSAGE)
    } else if (isServiceInstalled()) {
        console.log("Chapters is not running. Start it with: chapters start (logs: journalctl --user -u chapters)")
    } else {
        console.log(`Chapters is not running. Its log is at ${serverLogFile()}.`)
    }
}

async function restart(): Promise<void> {
    if (isServiceInstalled()) {
        await restartService()
    } else {
        await stop()
        // Give the old process a moment to release the port.
        await new Promise((resolve) => setTimeout(resolve, 500))
    }

    await ensureServerRunning()
    console.log(`Chapters is running at ${linkUrl}.`)
}

async function service(action: string | undefined): Promise<void> {
    if (action === "install") {
        await installService()
        await ensureServerRunning()
        console.log(`Installed ${serviceUnitFile} and started the server at ${linkUrl}.`)
    } else if (action === "uninstall") {
        await uninstallService()
        console.log("Removed the service. The server is stopped.")
    } else {
        console.log(isServiceInstalled() ? `Installed: ${serviceUnitFile}` : "The service is not installed.")
    }
}

async function linear(action: string | undefined, args: string[]): Promise<void> {
    if (action === "login") {
        const { values } = parseArgs({ args, options: { "key-file": { type: "string" } } })
        const keySource = values["key-file"] ?? "/dev/stdin"
        const key = (await readFile(keySource, "utf8")).trim()
        if (!key) {
            throw new Error("No key was given. Pass --key-file <path> or pipe the key in.")
        }

        // Asking Linear who the key belongs to proves it works before it is stored.
        const accountName = await linearAccountName(key)
        await mkdir(dataDirectory(), { recursive: true, mode: 0o700 })
        await saveLinearKey(key)
        console.log(`Connected Linear as ${accountName}.`)
    } else if (action === "logout") {
        await removeLinearKey()
        console.log("Removed the Linear key.")
    } else {
        const key = await readLinearKey()
        console.log(key ? `Linear is connected as ${await linearAccountName(key)}.` : "Linear is not connected.")
    }
}

async function stop(): Promise<void> {
    if (isServiceInstalled()) {
        await stopService()
        console.log("Stopped the Chapters service.")
        return
    }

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
        case "service":
            return service(args[0])
        case "linear":
            return linear(args[0], args.slice(1))
        case "tunnel":
            return tunnel(args[0], args.slice(1))
        case "note":
            return note(args[0], args.slice(1))
        case "action":
            return action(args[0], args.slice(1))
        case "screens":
            return screens(args[0], args.slice(1))
        case "lookup":
            return lookup(args)
        // Not for people either: Claude Code runs it as a hook while Claude answers a question in a review.
        case "web-pages":
            return webPagesHook(args[0] ?? "")
        case "agent":
            if (args[0] === "install") {
                console.log(await installAgentSkill())
            } else if (args[0] === "uninstall") {
                console.log(await uninstallAgentSkill())
            } else {
                console.log("Usage: chapters agent install | uninstall")
            }
            return
        default:
            console.log(USAGE)
            process.exitCode = command === undefined || command === "help" || command === "--help" ? 0 : 1
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
})
