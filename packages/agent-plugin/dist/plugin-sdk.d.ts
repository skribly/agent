import type { AuditSeverity, PluginManifest, TaskEvent, TrackerEvent } from './plugin-api.js';
export interface PluginResponse {
    status: number;
    headers: Record<string, string>;
    text: string;
}
export interface ProgramResult {
    code: number;
    stdout: string;
    stderr: string;
}
export interface PluginContext {
    readonly name: string;
    readonly apiVersion: string;
    readonly language: string;
    files: {
        read(path: string): Promise<string>;
        write(path: string, text: string): Promise<void>;
    };
    net: {
        fetch(url: string, init?: {
            method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
            headers?: Record<string, string>;
            body?: string;
        }): Promise<PluginResponse>;
    };
    programs: {
        run(program: string, args: string[], options?: {
            cwd?: string;
            timeoutMs?: number;
        }): Promise<ProgramResult>;
    };
    t(key: string, vars?: Record<string, string | number>): string;
    log(level: 'info' | 'warn' | 'error', message: string): void;
}
export interface TaskInfo {
    id: string;
    title: string;
    stage: string;
    project: string;
}
export interface TrackerInfo {
    tracker: string;
    key: string;
    title: string;
}
export interface AuditFinding {
    file: string;
    line: number;
    message: string;
    severity?: AuditSeverity;
}
type Ids<T> = T extends ReadonlyArray<{
    id: infer I;
}> ? I : never;
type Events<T> = T extends ReadonlyArray<{
    event: infer E;
}> ? E : never;
type Declared<M, K extends keyof PluginManifest['contributes'], Fallback> = M extends {
    contributes: Record<K, infer L>;
} ? K extends 'taskHooks' | 'trackerHooks' ? Events<L> : Ids<L> : Fallback;
export interface PluginHandlers<M = PluginManifest> {
    commands?: Partial<Record<Declared<M, 'commands', string> & string, () => Promise<void> | void>>;
    taskHooks?: Partial<Record<Declared<M, 'taskHooks', TaskEvent> & TaskEvent, (task: TaskInfo) => Promise<void> | void>>;
    trackerHooks?: Partial<Record<Declared<M, 'trackerHooks', TrackerEvent> & TrackerEvent, (item: TrackerInfo) => Promise<void> | void>>;
    pipelineSteps?: Partial<Record<Declared<M, 'pipelineSteps', string> & string, (input: {
        project: string;
    }) => Promise<{
        ok: boolean;
        summary: string;
    }>>>;
    auditRules?: Partial<Record<Declared<M, 'auditRules', string> & string, (input: {
        project: string;
        files: string[];
    }) => Promise<AuditFinding[]>>>;
    statusItems?: Partial<Record<Declared<M, 'statusItems', string> & string, () => Promise<string> | string>>;
}
export interface PluginModule<M = PluginManifest> {
    activate(context: PluginContext): Promise<PluginHandlers<M>> | PluginHandlers<M>;
    deactivate?(): Promise<void> | void;
}
export declare function definePlugin<const M = PluginManifest>(plugin: PluginModule<M>, _manifest?: M): PluginModule<M>;
export {};
