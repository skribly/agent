/*
 * What a person may grant a plugin: only what its manifest declares, or less. A files grant names some of the
 * declared paths (or folders inside them) and may be write only where the declaration is; a network grant names some
 * of the declared hosts (a `*.` host covers its subdomains, not the bare domain, as in the broker's check); a commands grant names some of the declared programs.
 * checkGrants lists every grant that goes beyond the declaration, so the review page can refuse it with the reason,
 * and describeGrant turns a permission into the plain words the review page shows next to its switch. Pure and shared
 * by both processes.
 */
import type { PluginPermission } from './plugin-api'

const underPath = (wanted: string, declared: string): boolean =>
  wanted === declared || wanted.startsWith(declared.endsWith('/') ? declared : `${declared}/`)

const underHost = (wanted: string, declared: string): boolean =>
  wanted === declared || (declared.startsWith('*.') && wanted.endsWith(declared.slice(1)))

export function coveredBy(grant: PluginPermission, declared: PluginPermission[]): boolean {
  switch (grant.kind) {
    case 'files':
      return grant.paths.every((wanted) =>
        declared.some(
          (d) => d.kind === 'files' && (d.write || !grant.write) && d.paths.some((p) => underPath(wanted, p))
        )
      )
    case 'network':
      return grant.hosts.every((wanted) =>
        declared.some((d) => d.kind === 'network' && d.hosts.some((h) => underHost(wanted, h)))
      )
    case 'commands':
      return grant.programs.every((wanted) =>
        declared.some((d) => d.kind === 'commands' && d.programs.includes(wanted))
      )
    default:
      return false
  }
}

export function describeGrant(grant: PluginPermission): string {
  switch (grant.kind) {
    case 'files':
      return `${grant.write ? 'read and write' : 'read'} files in ${grant.paths.join(', ')}`
    case 'network':
      return `connect to ${grant.hosts.join(', ')}`
    case 'commands':
      return `run ${grant.programs.join(', ')}`
    default:
      return 'unknown permission'
  }
}

export function checkGrants(granted: PluginPermission[], declared: PluginPermission[]): string[] {
  return granted.flatMap((grant, i) =>
    coveredBy(grant, declared) ? [] : [`grant ${i + 1} (${describeGrant(grant)}) is not declared by the plugin`]
  )
}
