/** Maps over items with at most `limit` tasks running at once, keeping the results in input order. */
export async function mapWithLimit<Item, Result>(
    items: readonly Item[],
    limit: number,
    task: (item: Item) => Promise<Result>,
): Promise<Result[]> {
    const results = new Array<Result>(items.length)
    let nextPosition = 0

    async function worker(): Promise<void> {
        while (nextPosition < items.length) {
            const position = nextPosition
            nextPosition += 1
            results[position] = await task(items[position] as Item)
        }
    }

    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))

    return results
}
