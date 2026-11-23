// Runs the server and the page's dev server side by side, restarting the server when its source changes.
// While this runs, open a link that `chapters open` prints with its start changed to http://127.0.0.1:5173. The page
// reloads itself as you edit it.
import { spawn } from "node:child_process"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const commands = [[require.resolve("tsx/cli"), "watch", "src/server/main.ts"], [require.resolve("vite/bin/vite.js")]]

const children = commands.map((args) => spawn(process.execPath, args, { stdio: "inherit" }))

function stopAll() {
    for (const child of children) {
        child.kill("SIGTERM")
    }
}

for (const child of children) {
    child.on("exit", (exitCode) => {
        stopAll()
        process.exitCode = exitCode ?? 0
    })
}
process.on("SIGINT", stopAll)
process.on("SIGTERM", stopAll)
