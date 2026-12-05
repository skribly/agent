/*
 * This module runs asynchronous work over a list strictly one item after another.
 * It replaces awaiting inside loops where order and side effects matter.
 */

export const eachSequential = <T>(
  items: readonly T[],
  fn: (item: T, index: number) => Promise<void> | void
): Promise<void> =>
  items.reduce<Promise<void>>((chain, item, index) => chain.then(() => fn(item, index)), Promise.resolve())

export const untilSequential = async <T>(
  items: readonly T[],
  fn: (item: T, index: number) => Promise<boolean | void> | boolean | void
): Promise<boolean> => {
  const step = async (index: number): Promise<boolean> => {
    if (index >= items.length) return false
    if (await fn(items[index], index)) return true
    return step(index + 1)
  }
  return step(0)
}
