import react from "@vitejs/plugin-react"
import { defineConfig, type ProxyOptions } from "vite"

import { SIGN_IN_PATH } from "./src/server/browserAccess"
import { serverPort } from "./src/server/paths"
import { GITHUB_ATTACHMENT_PATH } from "./src/shared/pullRequest"

/** Where Vite serves the page during development. It is fixed, since the proxy below goes by it. */
const DEVELOPMENT_PORT = 5173
const developmentOrigin = `http://127.0.0.1:${DEVELOPMENT_PORT}`
const serverAddress = `http://127.0.0.1:${serverPort()}`

/**
 * During development the page comes from Vite, which passes the server's own paths on to the Chapters server. The
 * page's requests stay at its one origin, as they do in production, and the server lets them in by it. It is
 * addressed by its own name, the only one it answers to.
 */
const toServer: ProxyOptions = { target: serverAddress, changeOrigin: true }

/**
 * The event stream's socket is let in by the origin a browser states for it, which the server compares with its
 * own address. The page's socket is passed on as one from the server's origin. A socket another site opens keeps
 * its own origin, and is refused.
 */
const toServerSocket: ProxyOptions = {
    ...toServer,
    ws: true,
    configure: (proxy) => {
        proxy.on("proxyReqWs", (outgoing, incoming) => {
            if (incoming.headers.origin === developmentOrigin) {
                outgoing.setHeader("origin", serverAddress)
            }
        })
    },
}

export default defineConfig({
    root: "src/web",
    // Relative, because through the hub the server's files sit under the machine's path, such as `/boat/`.
    base: "./",
    plugins: [react()],
    build: {
        outDir: "../../dist/web",
        emptyOutDir: true,
        manifest: true,
    },
    server: {
        host: "127.0.0.1",
        port: DEVELOPMENT_PORT,
        strictPort: true,
        // As the server does: no other site may show the page in a frame.
        headers: { "Content-Security-Policy": "frame-ancestors 'none'", "X-Frame-Options": "DENY" },
        proxy: { "/trpc": toServerSocket, [GITHUB_ATTACHMENT_PATH]: toServer, [SIGN_IN_PATH]: toServer },
    },
})
