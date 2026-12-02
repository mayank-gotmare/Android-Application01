import { Queue as BullQueue, Worker as BullWorker } from 'bullmq';
type JobHandler = (job: any) => Promise<any>;
declare class MemoryQueue {
    name: string;
    bullQueue: BullQueue | null;
    static timers: Map<string, NodeJS.Timeout>;
    static workers: Map<string, JobHandler>;
    constructor(name: string, opts?: any);
    add(name: string, data: any, opts?: any): Promise<import("bullmq").Job<any, any, string, import("bullmq").JobProgress> | {
        name: string;
        data: any;
        id: any;
        remove: () => Promise<void>;
    }>;
    getJob(jobId: string): Promise<import("bullmq").Job<any, any, string, import("bullmq").JobProgress> | {
        remove: () => Promise<void>;
    }>;
    static dispatch(queueName: string, job: any): void;
}
declare class MemoryWorker {
    bullWorker: BullWorker | null;
    constructor(queueName: string, handler: JobHandler);
}
export declare function getQueueHealth(): {
    mode: "memory" | "bullmq";
    queues: string[];
    pendingInMemoryTimers: number;
};
export { MemoryQueue as Queue, MemoryWorker as Worker };
//# sourceMappingURL=memoryQueue.d.ts.map