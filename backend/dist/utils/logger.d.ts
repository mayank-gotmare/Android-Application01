import type { NextFunction, Request, Response } from 'express';
export interface LogContext {
    traceId: string;
    userId?: string;
    orderId?: string;
}
export declare function setLogContext(partial: Partial<LogContext>): void;
export declare function getTraceId(): string | undefined;
export declare function redactSensitiveData(value: unknown, depth?: number): unknown;
export declare const logger: {
    info: (event: string, meta?: Record<string, unknown>) => void;
    warn: (event: string, meta?: Record<string, unknown>) => void;
    error: (event: string, meta?: Record<string, unknown>) => void;
};
export declare function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void;
//# sourceMappingURL=logger.d.ts.map