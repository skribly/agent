/*
 * Types for scripts/agent-plugin.mjs.
 */
export declare const PACKAGE_DIR: string
export declare const SOURCES: string[]
export declare function buildPackage(base?: string): Map<string, string>
export declare function differences(base?: string): string[]
