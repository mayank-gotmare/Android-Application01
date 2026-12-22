export declare function getLiveConfigMap(): Promise<Record<string, string>>;
export declare function getLiveConfigValue(key: string, fallback?: string): Promise<string>;
export declare function isKillSwitchEnabled(key: string): Promise<boolean>;
export declare function invalidateConfigCache(updatedEntries?: Record<string, string>): Promise<void>;
//# sourceMappingURL=configCache.d.ts.map