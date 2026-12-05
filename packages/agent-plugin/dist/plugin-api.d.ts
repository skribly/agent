export declare const PLUGIN_API_VERSION = "1.0.0";
export declare const PLUGIN_MANIFEST_FILE = "skribly-plugin.json";
export declare const CONTRIBUTION_KINDS: readonly ['views', 'commands', 'settingsSections', 'taskHooks', 'trackerHooks', 'pipelineSteps', 'auditRules', 'statusItems', 'languages'];
export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number];
export declare const TASK_EVENTS: readonly ['started', 'stageChanged', 'done'];
export type TaskEvent = (typeof TASK_EVENTS)[number];
export declare const TRACKER_EVENTS: readonly ['taskChanged', 'commentAdded'];
export type TrackerEvent = (typeof TRACKER_EVENTS)[number];
export declare const AUDIT_SEVERITIES: readonly ['low', 'medium', 'high', 'critical'];
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number];
export type PluginPermission = {
    kind: 'files';
    paths: string[];
    write: boolean;
} | {
    kind: 'network';
    hosts: string[];
} | {
    kind: 'commands';
    programs: string[];
};
export interface Titled {
    id: string;
    title: string;
}
export interface PluginContributions {
    views: Titled[];
    commands: Titled[];
    settingsSections: Titled[];
    taskHooks: Array<{
        event: TaskEvent;
    }>;
    trackerHooks: Array<{
        event: TrackerEvent;
    }>;
    pipelineSteps: Titled[];
    auditRules: Array<Titled & {
        severity: AuditSeverity;
    }>;
    statusItems: Titled[];
    languages: Array<{
        code: string;
        file: string;
    }>;
}
export interface PluginManifest {
    name: string;
    displayName: string;
    version: string;
    description: string;
    apiVersion: string;
    main: string;
    permissions: PluginPermission[];
    contributes: PluginContributions;
}
export type ManifestResult = {
    ok: true;
    manifest: PluginManifest;
} | {
    ok: false;
    problems: string[];
};
export declare const isPluginName: (value: unknown) => value is string;
export declare function insidePlugin(file: string): boolean;
export declare const foldPart: (part: string) => string;
export declare const foldPath: (file: string) => string;
export declare function underPath(file: string, folder: string): boolean;
export declare const writablePaths: (permissions: PluginPermission[]) => string[];
export declare const isDataPath: (permissions: PluginPermission[], file: string) => boolean;
export declare function supportsApi(range: string, version?: string): boolean;
export declare function validateManifest(raw: unknown): ManifestResult;
