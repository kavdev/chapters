import { writeFile } from "node:fs/promises"
import { join } from "node:path"

import { chromium, type Browser, type Page } from "playwright"

import type { ScreenShot, Step } from "../../shared/screens"

import { imageName, imageUrl, runDirectory } from "./files"
import type { LoginCookie, Recipe } from "./recipe"
import { describeStop, hidingStyle, locate, pngSize, type PlannedScreen } from "./steps"

/** How long one step may take before it counts as failed. */
const STEP_TIMEOUT_MILLISECONDS = 15_000
/**
 * The same on the side without the commit. The steps were tried with the commit, so a step that can't be done
 * here most often clicks what the commit adds, and that is not worth waiting long for.
 */
const BEFORE_STEP_TIMEOUT_MILLISECONDS = 5_000
/** How long a page may take to load. A dev server compiles a page on its first visit, which can take a while. */
const LOAD_TIMEOUT_MILLISECONDS = 120_000
/** Time for the page to settle after the last step before the screenshot is taken. */
const SETTLE_MILLISECONDS = 500

export type CaptureTarget = {
    runId: string
    side: "before" | "after"
    baseUrl: string
    cookies: readonly LoginCookie[]
    recipe: Recipe
}

/**
 * Fails with what to run when Playwright's browser is not on this machine. Asked before a run starts the app, so
 * a missing browser costs no app start and no usage.
 */
export async function checkBrowser(): Promise<void> {
    try {
        const browser = await chromium.launch({ headless: true })
        await browser.close()
    } catch (error) {
        throw new Error(
            `The browser that takes the screenshots could not be started. Run \`npx playwright install chromium\` in Chapters' checkout. ${firstLine(error)}`,
        )
    }
}

/**
 * Takes every screen on one side of the commit, in order, and writes the screenshots to the run's directory. Each
 * screen gets a fresh browser context, so what one screen's steps did can't leak into the next. A screen that
 * can't be opened is reported as failed and the others are still taken.
 */
export async function captureScreens(
    screens: readonly PlannedScreen[],
    target: CaptureTarget,
    signal: AbortSignal,
): Promise<ScreenShot[]> {
    const browser = await chromium.launch({ headless: true })
    const closeOnAbort = (): void => void browser.close()
    signal.addEventListener("abort", closeOnAbort)
    try {
        const shots: ScreenShot[] = []
        for (const [index, screen] of screens.entries()) {
            signal.throwIfAborted()
            shots.push(await captureScreen(browser, screen, index + 1, target))
        }

        return shots
    } finally {
        signal.removeEventListener("abort", closeOnAbort)
        await browser.close()
    }
}

/**
 * Takes one screen. When a step can't be done, or the part to take is not on the page, the screenshot is of the
 * page as it stands and the shot says where it stopped: on the side without the commit, that is how the app looked
 * before the commit added what the step needs.
 */
async function captureScreen(
    browser: Browser,
    screen: PlannedScreen,
    position: number,
    target: CaptureTarget,
): Promise<ScreenShot> {
    const { recipe } = target
    const isPhone = screen.viewport === "phone"
    const context = await browser.newContext({
        viewport: recipe.viewports[screen.viewport],
        deviceScaleFactor: recipe.deviceScaleFactor,
        // A phone's browser lays a page out by its viewport tag and answers to touch, which is what the app sees.
        isMobile: isPhone,
        hasTouch: isPhone,
    })
    try {
        await context.addCookies(
            target.cookies.map((cookie) => ({
                name: cookie.name,
                value: cookie.value,
                domain: "localhost",
                path: "/",
            })),
        )
        if (recipe.hideSelectors.length > 0) {
            await context.addInitScript(hideOnEveryPage, hidingStyle(recipe.hideSelectors))
        }

        const page = await context.newPage()
        try {
            await page.goto(new URL(screen.path, target.baseUrl).href, {
                waitUntil: "load",
                timeout: LOAD_TIMEOUT_MILLISECONDS,
            })
        } catch (error) {
            return { status: "failed", error: `Could not open ${screen.path}. ${firstLine(error)}` }
        }

        const timeout = target.side === "before" ? BEFORE_STEP_TIMEOUT_MILLISECONDS : STEP_TIMEOUT_MILLISECONDS
        let stopReason: string | null = null
        for (const [index, step] of screen.steps.entries()) {
            try {
                await performStep(page, step, timeout)
            } catch {
                stopReason = describeStop(index + 1, step, await isMissing(page, step))
                break
            }
        }

        await page.waitForTimeout(SETTLE_MILLISECONDS)
        const region = screen.capture.selector ? page.locator(screen.capture.selector).first() : null
        const hasRegion = region !== null && (await region.isVisible().catch(() => false))
        if (region !== null && !hasRegion) {
            stopReason ??= `The part of the page to take, \`${screen.capture.selector}\`, is not here.`
        }

        let image: Buffer
        try {
            // Animations are jumped to their end, so a spinner or a transition caught midway is not a difference.
            image =
                region !== null && hasRegion
                    ? await region.screenshot({ animations: "disabled", timeout })
                    : await page.screenshot({
                          fullPage: stopReason === null && screen.capture.fullPage,
                          animations: "disabled",
                          timeout,
                      })
        } catch (error) {
            return { status: "failed", error: `Could not take the screenshot. ${firstLine(error)}` }
        }

        const name = imageName(position, target.side)
        await writeFile(join(runDirectory(target.runId), name), image)
        // Given in CSS pixels, the size the screen has in the browser, so a screenshot taken at a device scale of 2
        // is not shown twice as large.
        const size = pngSize(image)
        const screenshot = {
            image: imageUrl(target.runId, name),
            width: Math.round(size.width / recipe.deviceScaleFactor),
            height: Math.round(size.height / recipe.deviceScaleFactor),
        }

        return stopReason === null
            ? { status: "captured", ...screenshot }
            : { status: "stopped", ...screenshot, reason: stopReason }
    } finally {
        await context.close()
    }
}

async function performStep(page: Page, step: Step, timeout: number): Promise<void> {
    const options = { timeout }
    switch (step.action) {
        case "click":
            return locate(page, step.target).click(options)
        case "hover":
            return locate(page, step.target).hover(options)
        case "scrollTo":
            return locate(page, step.target).scrollIntoViewIfNeeded(options)
        case "fill":
            return locate(page, step.target).fill(step.value, options)
        case "waitFor":
            return locate(page, step.target).waitFor({ state: "visible", ...options })
        case "press":
            return page.keyboard.press(step.key)
    }
}

/** Whether the element a failed step was after is not on the page at all, rather than there and out of reach. */
async function isMissing(page: Page, step: Step): Promise<boolean> {
    if (!("target" in step)) {
        return false
    }

    return (
        (await locate(page, step.target)
            .count()
            .catch(() => 0)) === 0
    )
}

/**
 * Runs in the browser before each page's own scripts, where the document has no elements yet, so the style is
 * added once the page's markup is in.
 */
function hideOnEveryPage(css: string): void {
    document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style")
        style.textContent = css
        document.head.append(style)
    })
}

/** Playwright's messages go on for lines with a call log. The first line says what went wrong. */
function firstLine(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error)

    return message.split("\n")[0]?.trim() ?? message
}
