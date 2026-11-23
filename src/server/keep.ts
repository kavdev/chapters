export type Kept<Value> = { readAt: number; value: Promise<Value> }

/** Reads through a store of promises that are reused while fresh and dropped when they fail. */
export function keep<Value>(
    store: Map<string, Kept<Value>>,
    key: string,
    freshFor: number,
    read: () => Promise<Value>,
): Promise<Value> {
    const known = store.get(key)
    if (known && Date.now() - known.readAt < freshFor) {
        return known.value
    }

    const value = read()
    store.set(key, { readAt: Date.now(), value })
    value.catch(() => store.delete(key))

    return value
}
