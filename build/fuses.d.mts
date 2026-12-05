/*
 * Types for build/fuses.mjs.
 */
import type { FuseV1Config } from '@electron/fuses'

export interface PackContext {
  appOutDir: string
  electronPlatformName: string
  packager: { appInfo: { productFilename: string }; executableName: string }
}
export const FUSES: Readonly<Record<number, boolean>>
export function fuseTarget(context: PackContext): string
export function fuseConfig(context: PackContext): FuseV1Config
export default function afterPack(context: PackContext): Promise<void>
