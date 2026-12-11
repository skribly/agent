/*
 * Looks up a method by name in a fixed table of handlers: the IPC handlers of src/main/ipc.ts and the control API
 * methods of src/main/services/control.ts. Only the table's own entries count, so a name such as `constructor`,
 * `valueOf` or `__proto__` never reaches a function inherited from Object.prototype.
 */
export function ownMethod<T>(table: Readonly<Record<string, T>>, name: unknown): T | undefined {
  return typeof name === 'string' && Object.hasOwn(table, name) ? table[name] : undefined
}
