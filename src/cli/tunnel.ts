/**
 * `chapters tunnel`: links this machine to the hub, so its reviews open from a phone or any browser away from it.
 *
 * Linking makes a Cloudflare tunnel and a Workers VPC service for the machine, both named `chapters-<machine>`,
 * runs cloudflared beside the Chapters service, and deploys the hub again with a binding for each machine. It
 * drives Cloudflare's `cf` command from the hub's own deploy tools, with whatever sign-in `cf` has: `cf auth
 * login` on this machine, or an API token in CLOUDFLARE_API_TOKEN.
 */

import { execFile, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { rm, writeFile } from "node:fs/promises"
import { hostname } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { parseArgs, promisify } from "node:util"

import { dataDirectory, projectRoot, serverPort, tunnelSettingsFile, tunnelTokenFile } from "../server/paths"
import { hubMachineUrl, readTunnelSettings, type TunnelSettings } from "../server/tunnel"

import { ensureServerRunning } from "./server"
import {
    installTunnelService,
    isServiceInstalled,
    restartService,
    tunnelServiceState,
    uninstallTunnelService,
} from "./service"

const run = promisify(execFile)

const hubDirectory = join(projectRoot, "hub")
const cfCommand = join(hubDirectory, "node_modules", ".bin", "cf")

/** The prefix of the tunnel and VPC service of each machine. The hub gets a binding for every such service. */
const NAME_PREFIX = "chapters-"

/** Workers VPC needs at least this cloudflared, per https://developers.cloudflare.com/workers-vpc/configuration/tunnel/ */
const OLDEST_CLOUDFLARED = [2025, 7, 0]

const SIGN_IN_HELP = `Sign in to Cloudflare first, with: chapters tunnel login
Or set CLOUDFLARE_API_TOKEN to an API token for the one command.`

type CfAccount = { id: string; name?: string }
type CfWhoami = { authenticated?: boolean; accounts?: CfAccount[] }
type CfTunnel = { id: string; name: string; status?: string; deleted_at?: string | null }
type CfService = {
    service_id: string
    name: string
    http_port?: number | null
    host?: { ipv4?: string | null; network?: { tunnel_id?: string } | null }
}
type CfAccessApp = {
    domain?: string
    self_hosted_domains?: string[]
    aud?: string
    policies?: { decision?: string; include?: { email?: { email?: string } }[] }[]
}

/**
 * Where `cf` runs, apart from the hub's deploy. In the hub's folder it reads the hub's config for any command, and
 * that config needs the values a deploy writes.
 */
function cfDirectory(): string {
    return dataDirectory()
}

/**
 * Runs `cf` and reads its JSON answer. Its messages go to stderr, which is shown only when it fails. The answer
 * itself is never shown or put in an error, because some answers hold a tunnel's secret.
 */
async function cf<Answer>(args: string[]): Promise<Answer | null> {
    const command = `cf ${args.slice(0, 3).join(" ")}`
    const { stdout } = await run(cfCommand, args, {
        cwd: cfDirectory(),
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, NO_COLOR: "1" },
    }).catch((error: { stderr?: string }) => {
        const stderr = error.stderr?.trim()
        throw new Error(`${command} failed.${stderr ? `\n${stderr}` : ""}`)
    })

    if (!stdout.trim()) {
        return null
    }
    try {
        return JSON.parse(stdout) as Answer
    } catch {
        throw new Error(`${command} gave an answer that isn't JSON.`)
    }
}

async function cfList<Item>(args: string[]): Promise<Item[]> {
    const answer = await cf<Item[]>(args)

    return Array.isArray(answer) ? answer : []
}

/** Installs the hub's deploy tools (`cf` and wrangler, at the versions they're known to work together) once. */
async function ensureDeployTools(): Promise<void> {
    if (existsSync(cfCommand)) {
        return
    }

    console.log("Installing the hub's deploy tools…")
    const npm = join(dirname(process.execPath), "npm")
    await run(existsSync(npm) ? npm : "npm", ["ci", "--no-audit", "--no-fund"], { cwd: hubDirectory })
}

/** The Cloudflare account `cf` is signed in to. */
async function signedInAccount(): Promise<CfAccount> {
    const whoami = await cf<CfWhoami>(["auth", "whoami"]).catch(() => null)
    if (!whoami?.authenticated) {
        throw new Error(SIGN_IN_HELP)
    }

    const named = process.env.CLOUDFLARE_ACCOUNT_ID
    const accounts = whoami.accounts ?? []
    const account = named ? { id: named } : accounts.length === 1 ? accounts[0] : undefined
    if (!account) {
        throw new Error("cf is signed in to several Cloudflare accounts. Name one with CLOUDFLARE_ACCOUNT_ID.")
    }

    return account
}

/** `chapters.example.com` from what was typed, which may be a link. */
function hubDomainOf(typed: string): string {
    const url = new URL(typed.includes("://") ? typed : `https://${typed}`)
    if (url.protocol !== "https:") {
        throw new Error("The hub is reached over HTTPS.")
    }

    return url.host
}

function defaultMachineName(): string {
    return hostname()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "")
}

function checkMachineName(name: string): void {
    // `cdn-cgi` is where Cloudflare answers on every site, Access's sign-in included.
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name) || name === "cdn-cgi") {
        throw new Error(
            `"${name}" can't name a machine. Use lowercase letters, digits and dashes, such as --name boat.`,
        )
    }
}

/** The binding that reaches a machine, in the hub's `env`: `boat-2` is `MACHINE_BOAT_2`. */
function bindingName(machine: string): string {
    return `MACHINE_${machine.toUpperCase().replaceAll("-", "_")}`
}

/** cloudflared from --cloudflared or the PATH, checked to be new enough for Workers VPC. */
async function findCloudflared(named: string | undefined): Promise<string> {
    // systemd runs it by this path, so it is made absolute.
    const candidates = named
        ? [resolve(named)]
        : (process.env.PATH ?? "").split(delimiter).map((directory) => join(directory, "cloudflared"))
    const found = candidates.find((candidate) => existsSync(candidate))
    if (!found) {
        throw new Error(
            "cloudflared isn't installed. Install it from https://github.com/cloudflare/cloudflared/releases, " +
                "or name it with --cloudflared <path>.",
        )
    }

    const { stdout } = await run(found, ["--version"])
    const version = /(\d+)\.(\d+)\.(\d+)/.exec(stdout)?.slice(1).map(Number) ?? []
    // The first part that differs decides, as in 2025.10.1 against 2025.7.0.
    const differing = OLDEST_CLOUDFLARED.findIndex((part, index) => (version[index] ?? 0) !== part)
    const isTooOld = differing !== -1 && (version[differing] ?? 0) < (OLDEST_CLOUDFLARED[differing] ?? 0)
    if (isTooOld) {
        throw new Error(`${found} is too old (${stdout.trim()}). Workers VPC needs 2025.7.0 or newer.`)
    }

    return found
}

/**
 * The hub's sign-in: the Access team, and the Access application on the hub's address, with the one email it
 * lets in. The hub passes whatever reaches it on to the machines, so it is never linked without Access.
 */
async function accessFor(domain: string, email: string | undefined) {
    const organizations = await cf<{ auth_domain?: string } | { auth_domain?: string }[]>([
        "zero-trust",
        "organizations",
        "list",
    ])
    const teamDomain = (Array.isArray(organizations) ? organizations[0] : organizations)?.auth_domain
    if (!teamDomain) {
        throw new Error("This Cloudflare account has no Zero Trust team. Turn on Zero Trust first.")
    }

    const applications = await cfList<CfAccessApp>(["zero-trust", "access", "applications", "list"])
    const application = applications.find(
        (candidate) => candidate.domain === domain || candidate.self_hosted_domains?.includes(domain),
    )
    if (!application?.aud) {
        throw new Error(
            `No Access application protects ${domain}. Create one that lets in only you first: the hub passes ` +
                "whatever reaches it on to your machines.",
        )
    }

    const allowed = new Set(
        (application.policies ?? [])
            .filter((policy) => policy.decision === "allow")
            .flatMap((policy) => policy.include ?? [])
            .map((rule) => rule.email?.email?.toLowerCase())
            .filter((address): address is string => Boolean(address)),
    )
    const owner = email?.toLowerCase() ?? (allowed.size === 1 ? [...allowed][0] : undefined)
    if (!owner) {
        throw new Error(
            `The Access application for ${domain} doesn't let in exactly one email address. Name yours with ` +
                "--email, and only its sign-in will be let in.",
        )
    }

    return { teamDomain, audience: application.aud, email: owner }
}

async function ensureTunnel(name: string): Promise<string> {
    const tunnels = await cfList<CfTunnel>(["tunnels", "list", "--name", name])
    const existing = tunnels.find((tunnel) => tunnel.name === name && !tunnel.deleted_at)
    if (existing) {
        return existing.id
    }

    // A tunnel managed from Cloudflare's side: cloudflared needs only its token, and no config file.
    const created = await cf<{ id?: string }>(["tunnels", "create", "--name", name, "--config-src", "cloudflare"])
    if (!created?.id) {
        throw new Error(`cf made the tunnel ${name} but didn't say its id.`)
    }

    return created.id
}

/** Saves the tunnel's token where only this user can read it. It is never printed. */
async function saveTunnelToken(tunnelId: string): Promise<void> {
    const answer = await cf<string | { token?: string; result?: string }>(["tunnels", "token", "get", tunnelId])
    const token = typeof answer === "string" ? answer : (answer?.token ?? answer?.result)
    if (!token) {
        throw new Error("cf gave no token for the tunnel.")
    }

    await rm(tunnelTokenFile(), { force: true })
    await writeFile(tunnelTokenFile(), token.trim(), { mode: 0o600, flag: "wx" })
}

async function ensureService(name: string, tunnelId: string, port: number): Promise<string> {
    const body = JSON.stringify({
        type: "http",
        name,
        http_port: port,
        host: { ipv4: "127.0.0.1", network: { tunnel_id: tunnelId } },
    })
    const services = await cfList<CfService>(["workers-vpc", "services", "list"])
    const existing = services.find((service) => service.name === name)

    if (!existing) {
        const created = await cf<{ service_id?: string }>(["workers-vpc", "services", "create", "--body", body])
        if (!created?.service_id) {
            throw new Error(`cf made the VPC service ${name} but didn't say its id.`)
        }

        return created.service_id
    }

    const isCurrent =
        existing.http_port === port &&
        existing.host?.ipv4 === "127.0.0.1" &&
        existing.host.network?.tunnel_id === tunnelId
    if (!isCurrent) {
        await cf(["workers-vpc", "services", "update", existing.service_id, "--body", body])
    }

    return existing.service_id
}

/**
 * Deploys the hub with a binding for each machine's VPC service, leaving out `without`. Its output is shown as it
 * comes: it names the bindings, and holds nothing secret.
 */
async function deployHub(accountId: string, domain: string, without?: string): Promise<void> {
    const services = await cfList<CfService>(["workers-vpc", "services", "list"])
    const machines = services
        .filter((service) => service.name.startsWith(NAME_PREFIX) && service.name !== without && service.http_port)
        .map((service) => {
            const name = service.name.slice(NAME_PREFIX.length)

            return { name, binding: bindingName(name), port: service.http_port, serviceId: service.service_id }
        })
        .sort((first, second) => first.name.localeCompare(second.name))

    // It names the Cloudflare account and the machines' services, for this user's eyes only.
    await writeFile(
        join(hubDirectory, "deploy.json"),
        `${JSON.stringify({ accountId, domain, machines }, null, 4)}\n`,
        {
            mode: 0o600,
        },
    )

    console.log(
        `Deploying the hub at ${domain}, with ${machines.map((machine) => machine.name).join(", ") || "no machines"}…`,
    )
    await cfInTerminal(["deploy"], hubDirectory)
}

/** Runs `cf` with this terminal, for what it shows or asks as it goes. */
function cfInTerminal(args: string[], directory: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const child = spawn(cfCommand, args, { cwd: directory, stdio: "inherit" })
        child.on("error", reject)
        child.on("exit", (code) =>
            code === 0 ? resolve() : reject(new Error(`cf ${args.join(" ")} failed. Its output is above.`)),
        )
    })
}

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))

/** Waits up to half a minute for cloudflared to connect, which it does a few seconds after it starts. */
async function waitForTunnel(tunnelId: string): Promise<boolean> {
    for (let attempt = 0; attempt < 15; attempt += 1) {
        const tunnel = await cf<CfTunnel>(["tunnels", "get", tunnelId]).catch(() => null)
        if (tunnel?.status === "healthy") {
            return true
        }
        await sleep(2_000)
    }

    return false
}

async function link(args: string[]): Promise<void> {
    const { values } = parseArgs({
        args,
        options: {
            hub: { type: "string" },
            name: { type: "string" },
            email: { type: "string" },
            cloudflared: { type: "string" },
        },
    })
    const existing = await readTunnelSettings()

    if (!isServiceInstalled()) {
        throw new Error("cloudflared runs beside the Chapters service. Install that first: chapters service install")
    }

    const machine = values.name ?? existing?.machine ?? defaultMachineName()
    checkMachineName(machine)
    if (existing && existing.machine !== machine) {
        throw new Error(`This machine is linked as ${existing.machine}. Remove that first: chapters tunnel remove`)
    }

    const typedHub = values.hub ?? existing?.hubUrl
    if (!typedHub) {
        throw new Error("Name the hub's address: chapters tunnel --hub chapters.example.com")
    }
    const domain = hubDomainOf(typedHub)

    const cloudflared = await findCloudflared(values.cloudflared)
    await ensureDeployTools()
    const account = await signedInAccount()
    const access = await accessFor(domain, values.email ?? existing?.email)
    // Its own port, apart from the one browsers on this machine use (see AppServerOptions.tunnel).
    const port = existing?.port ?? serverPort() + 1
    const name = `${NAME_PREFIX}${machine}`

    console.log(`Linking this machine as ${machine}, for ${access.email}…`)
    const tunnelId = await ensureTunnel(name)
    await saveTunnelToken(tunnelId)
    const serviceId = await ensureService(name, tunnelId, port)

    const settings: TunnelSettings = { machine, hubUrl: `https://${domain}`, ...access, port, tunnelId, serviceId }
    await writeFile(tunnelSettingsFile(), `${JSON.stringify(settings, null, 4)}\n`, { mode: 0o600 })

    await installTunnelService(cloudflared)
    await restartService()
    await ensureServerRunning()
    await deployHub(account.id, domain)

    const isConnected = await waitForTunnel(tunnelId)
    console.log("")
    console.log(`Linked ${machine}. Open: ${hubMachineUrl(settings)}/`)
    if (!isConnected) {
        console.log("cloudflared hasn't connected yet. See: journalctl --user -u chapters-tunnel")
    }
    if (!process.env.CLOUDFLARE_API_TOKEN) {
        console.log("You can sign out of Cloudflare here now: chapters tunnel logout")
    }
}

async function status(): Promise<void> {
    const settings = await readTunnelSettings()
    if (!settings) {
        console.log("This machine isn't linked to a hub. Link it with: chapters tunnel --hub <address>")
        return
    }

    console.log(`Linked as ${settings.machine}: ${hubMachineUrl(settings)}/`)
    console.log(`Sign-in: ${settings.email}, through ${settings.teamDomain}`)
    console.log(`Tunnel:  cloudflared is ${await tunnelServiceState()} (logs: journalctl --user -u chapters-tunnel)`)

    // A request without a sign-in shows both that the server answers the tunnel and that it checks.
    const door = await fetch(`http://127.0.0.1:${settings.port}/trpc/health`, { signal: AbortSignal.timeout(2_000) })
        .then((response) => response.status)
        .catch(() => null)
    if (door === 403) {
        console.log(
            `Server:  answers the tunnel on 127.0.0.1:${settings.port}, and refuses requests without your sign-in`,
        )
    } else if (door === null) {
        console.log(`Server:  isn't answering the tunnel on 127.0.0.1:${settings.port}. Restart it: chapters restart`)
    } else {
        console.log(`Server:  answered a request without a sign-in with ${door}, where it should refuse it`)
    }
}

/** Deletes a tunnel. Cloudflare refuses while it still counts connections, for a few seconds after cloudflared stops. */
async function deleteTunnel(tunnelId: string): Promise<boolean> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
        try {
            await cf(["tunnels", "delete", tunnelId, "--force"])
            return true
        } catch {
            await sleep(3_000)
        }
    }

    return false
}

async function remove(): Promise<void> {
    const settings = await readTunnelSettings()
    if (!settings) {
        console.log("This machine isn't linked to a hub.")
        return
    }

    await ensureDeployTools()
    const account = await signedInAccount()
    const name = `${NAME_PREFIX}${settings.machine}`

    // The hub first, so no deployed binding points at the service when it goes.
    await deployHub(account.id, hubDomainOf(settings.hubUrl), name)
    await cf(["workers-vpc", "services", "delete", settings.serviceId, "--force"])
    await uninstallTunnelService()
    const isTunnelDeleted = await deleteTunnel(settings.tunnelId)

    await rm(tunnelTokenFile(), { force: true })
    await rm(tunnelSettingsFile(), { force: true })
    if (isServiceInstalled()) {
        await restartService()
    }

    console.log(`Removed ${settings.machine} from the hub.`)
    if (!isTunnelDeleted) {
        console.log(
            `Cloudflare didn't let the tunnel ${name} go yet. Delete it later: ${cfCommand} tunnels delete ${settings.tunnelId} --force`,
        )
    }
}

/**
 * Deploys the hub again from this checkout, with a binding for every linked machine, after a change to its code.
 * Unlike linking again, it leaves this machine's tunnel, cloudflared and server as they are.
 */
async function deploy(args: string[]): Promise<void> {
    const { values } = parseArgs({ args, options: { hub: { type: "string" } } })
    const settings = await readTunnelSettings()
    const typedHub = values.hub ?? settings?.hubUrl
    if (!typedHub) {
        throw new Error("Name the hub's address: chapters tunnel deploy --hub chapters.example.com")
    }
    const domain = hubDomainOf(typedHub)

    await ensureDeployTools()
    const account = await signedInAccount()
    // As when linking: the hub is never deployed where Access doesn't protect it.
    await accessFor(domain, settings?.email)
    await deployHub(account.id, domain)
    console.log(`Deployed the hub at https://${domain}/`)
}

export async function tunnel(action: string | undefined, args: string[]): Promise<void> {
    if (action === "status") {
        return status()
    }
    if (action === "deploy") {
        return deploy(args)
    }
    if (action === "remove") {
        return remove()
    }
    // Cloudflare's own sign-in, which shows a link and a code to approve on any device. Its options pass through.
    if (action === "login" || action === "logout") {
        await ensureDeployTools()
        return cfInTerminal(["auth", action, ...args], cfDirectory())
    }

    return link(action === undefined ? args : [action, ...args])
}
