/*
 * Test helper that narrows a possibly missing value and fails the test when it is missing.
 * It replaces non-null assertions in the tests.
 */

export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value')
  return value
}
