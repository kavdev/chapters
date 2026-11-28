import { QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { queryClient } from "./api"
import { App } from "./App"
import { DiffWorkers } from "./DiffWorkers"
import "@fontsource-variable/inter/opsz.css"
import "@fontsource-variable/geist-mono"
import "./global.css"
// Marks the page as laid out for a phone before it is first drawn.
import "./phone"

const root = document.getElementById("root")
if (!root) {
    throw new Error("The page has no #root element to render into.")
}

createRoot(root).render(
    <StrictMode>
        <QueryClientProvider client={queryClient}>
            <DiffWorkers>
                <App />
            </DiffWorkers>
        </QueryClientProvider>
    </StrictMode>,
)
