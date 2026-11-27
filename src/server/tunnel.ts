/**
 * How this machine is reached from away: the settings `chapters tunnel` saves when it links the machine to the
 * hub. The hub is a Cloudflare Worker behind Cloudflare Access, and it reaches this machine through a tunnel that
 * cloudflared keeps open from here. Without these settings Chapters is reached from this machine only.
 */

import { readFile } from "node:fs/promises"

import { z } from "zod"

import { tunnelSettingsFile } from "./paths"

const tunnelSettingsSchema = z.object({
    /** The machine's name, which is its path on the hub: `boat` is at `<hub>/boat/`. */
    machine: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    /** The hub's address, such as `https://chapters.example.com`. */
    hubUrl: z.url({ protocol: /^https$/ }),
    /** The Access team's sign-in domain, such as `example.cloudflareaccess.com`. */
    teamDomain: z.string().min(1),
    /** The audience tag of the hub's Access application. Every sign-in token for the hub names it. */
    audience: z.string().min(1),
    /** The one email whose sign-in is let in. */
    email: z.email(),
    /**
     * The loopback port the tunnel reaches. It is not the one browsers on this machine use, so a request can't
     * reach the server from the tunnel without being checked as one that came from away.
     */
    port: z.number().int().positive(),
    tunnelId: z.string().min(1),
    serviceId: z.string().min(1),
})

export type TunnelSettings = z.infer<typeof tunnelSettingsSchema>

/** The saved settings, or null when this machine hasn't been linked. A file that doesn't parse is an error. */
export async function readTunnelSettings(): Promise<TunnelSettings | null> {
    let text: string
    try {
        text = await readFile(tunnelSettingsFile(), "utf8")
    } catch {
        return null
    }

    return tunnelSettingsSchema.parse(JSON.parse(text))
}

/** The link to this machine on the hub: `https://chapters.example.com/boat`, with no slash at the end. */
export function hubMachineUrl(settings: TunnelSettings): string {
    return `${settings.hubUrl.replace(/\/+$/, "")}/${settings.machine}`
}
