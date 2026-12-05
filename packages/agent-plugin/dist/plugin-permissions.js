/*
 * The permission checks of the extension API (.docs/adr/0002-plugin-api.md): what a plugin asks for is compared with
 * what it declared in its manifest, and anything not declared is refused. A file path is relative to the plugin's
 * folder and covered by a declared path that is the same or a folder above it, and only for reading unless that
 * declaration has `write`. A host is covered by the same host name or by a `*.` wildcard, which covers subdomains and
 * never the bare domain, and only over https; an IP address, a port or a user in the address is refused. A program
 * is covered only by its exact declared name, never a path and never a shell line. Each check returns a reason the
 * broker logs. writablePaths and isDataPath (from plugin-api.ts, compared in any spelling the file systems treat as
 * the same) name the plugin's data: the declared paths it may write, which the folder digest skips and the plugin's
 * scheme never serves, so a plugin writing its data stays enabled but cannot load code it wrote. Pure and shared by both processes; the plugin host and
 * the review page use it.
 */
import { insidePlugin, isDataPath, writablePaths } from './plugin-api.js';
export { isDataPath, writablePaths };
const ALLOWED = { ok: true };
const refused = (reason) => ({ ok: false, reason });
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const PROGRAM = /^[A-Za-z0-9._-]{1,64}$/;
const covers = (declared, wanted) => wanted === declared || wanted.startsWith(`${declared}/`);
export function mayUseFile(permissions, file, write) {
    if (!insidePlugin(file))
        return refused(`the path ${file} leaves the plugin's folder`);
    const declared = permissions.filter((p) => p.kind === 'files' && p.paths.some((path) => covers(path, file)));
    if (declared.length === 0)
        return refused(`the path ${file} is not declared`);
    if (write && !declared.some((p) => p.kind === 'files' && p.write))
        return refused(`the path ${file} is declared for reading only`);
    return ALLOWED;
}
export function hostOf(url) {
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port)
            return null;
        return HOST.test(parsed.hostname) ? parsed.hostname : null;
    }
    catch {
        return null;
    }
}
export function mayReachHost(permissions, url) {
    const host = hostOf(url);
    if (host === null)
        return refused('only https addresses with a plain host name and no port are allowed');
    const hit = permissions.some((p) => p.kind === 'network' &&
        p.hosts.some((declared) => declared.startsWith('*.') ? host.endsWith(declared.slice(1)) && host !== declared.slice(2) : host === declared));
    return hit ? ALLOWED : refused(`the host ${host} is not declared`);
}
export function mayRunProgram(permissions, program) {
    if (!PROGRAM.test(program))
        return refused('a program is named by its name only, not a path or a shell line');
    const hit = permissions.some((p) => p.kind === 'commands' && p.programs.includes(program));
    return hit ? ALLOWED : refused(`the program ${program} is not declared`);
}
