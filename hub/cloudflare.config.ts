/**
 * How the hub is deployed. `chapters tunnel` writes `deploy.json` beside this file, from the Cloudflare account it
 * is signed in to, and then runs `cf deploy` here. Nothing about an account is kept in the repository.
 *
 * Each machine is a Workers VPC service named `chapters-<machine>`, and the hub gets one binding for each. A Worker
 * can only use the bindings it was deployed with, which is why linking a machine deploys the hub again.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"

import { bindings, defineConfig } from "cf/config"

import * as entrypoint from "./src/index.ts" with { type: "cf-worker" }

type Deploy = {
    accountId: string
    /** The hub's address, such as `chapters.example.com`. Cloudflare Access must already protect it. */
    domain: string
    machines: { name: string; binding: string; port: number; serviceId: string }[]
}

// `cf deploy` runs from this folder, and `import.meta.url` doesn't name this file once the config is bundled.
const deploy = JSON.parse(readFileSync(join(process.cwd(), "deploy.json"), "utf8")) as Deploy
const logo = readFileSync(join(process.cwd(), "..", "src", "web", "public", "logo.svg"), "utf8")

export default defineConfig({
    accountId: deploy.accountId,
    worker: {
        name: "chapters-hub",
        compatibilityDate: "2026-11-01",
        entrypoint,
        domains: [deploy.domain],
        // Only the address behind Access serves the hub: a workers.dev or preview address would skip the sign-in.
        workersDev: false,
        previewUrls: false,
        env: {
            LOGO: bindings.text(logo),
            MACHINES: bindings.json(deploy.machines.map(({ name, binding, port }) => ({ name, binding, port }))),
            ...Object.fromEntries(
                deploy.machines.map((machine) => [machine.binding, bindings.vpcService({ id: machine.serviceId })]),
            ),
        },
    },
})
