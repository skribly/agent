import { isDataPath, writablePaths, type PluginPermission } from './plugin-api.js';
export { isDataPath, writablePaths };
export type PermissionCheck = {
    ok: true;
} | {
    ok: false;
    reason: string;
};
export declare function mayUseFile(permissions: PluginPermission[], file: string, write: boolean): PermissionCheck;
export declare function hostOf(url: string): string | null;
export declare function mayReachHost(permissions: PluginPermission[], url: string): PermissionCheck;
export declare function mayRunProgram(permissions: PluginPermission[], program: string): PermissionCheck;
