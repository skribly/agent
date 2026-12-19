/*
 * Shared shape of one agent of the ACP Registry as the ACP Registry page in Settings lists it: the name, version and
 * description, the repository link, the registry's install instructions as read-only text, and the package install
 * command that runs only after the person confirms it (none for a binary distribution). This file imports nothing
 * from Node or Electron.
 */
export interface AcpRegistryEntry {
  id: string
  name: string
  version: string
  description: string
  repository?: string
  installCommandText?: string
  installCommand?: string
}
