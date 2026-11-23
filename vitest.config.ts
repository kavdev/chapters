import { defineConfig } from "vitest/config"

// Tests cover the rules that have to be right for a review to be trusted: what counts as the same diff, what
// state a file is in, which commit a rewritten one became. They run in Node, without a page or a server.
export default defineConfig({
    test: {
        include: ["src/**/*.test.ts"],
        environment: "node",
    },
})
