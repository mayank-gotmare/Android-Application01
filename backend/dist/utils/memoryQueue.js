import { Queue as BullQueue, Worker as BullWorker } from 'bullmq';
import { getBullMqConnection } from './redis.js';
const registeredQueues = new Set();
class MemoryQueue {
    name;
    bullQueue = null;
    static timers = new Map();
    static workers = new Map();
    constructor(name, opts) {
        this.name = name;
        registeredQueues.add(name);
        const connection = getBullMqConnection();
        if (connection) {
            this.bullQueue = new BullQueue(name, {
                defaultJobOptions: {
                    removeOnComplete: 50,
                    removeOnFail: 100,
                },
                ...(opts || {}),
                connection: connection,
            });
        }
    }
    async add(name, data, opts) {
        if (this.bullQueue) {
            return this.bullQueue.add(name, data, opts);
        }
        const jobId = opts?.jobId || Math.random().toString(36).slice(2, 11);
        const delay = opts?.delay || 0;
        const job = {
            name,
            data,
            id: jobId,
            remove: async () => {
                const timer = MemoryQueue.timers.get(jobId);
                if (timer) {
                    clearTimeout(timer);
                    MemoryQueue.timers.delete(jobId);
                }
            },
        };
        if (delay > 0) {
            const timer = setTimeout(() => {
                MemoryQueue.dispatch(this.name, job);
                MemoryQueue.timers.delete(jobId);
            }, Math.min(delay, 2_147_483_647));
            timer.unref?.();
            MemoryQueue.timers.set(jobId, timer);
        }
        else {
            setImmediate(() => {
                MemoryQueue.dispatch(this.name, job);
            });
        }
        return job;
    }
    async getJob(jobId) {
        if (this.bullQueue) {
            return this.bullQueue.getJob(jobId);
        }
        return {
            remove: async () => {
                const timer = MemoryQueue.timers.get(jobId);
                if (timer) {
                    clearTimeout(timer);
                    MemoryQueue.timers.delete(jobId);
                }
            },
        };
    }
    static dispatch(queueName, job) {
        const handler = MemoryQueue.workers.get(queueName);
        if (handler) {
            handler(job).catch((err) => console.error(`[In-Memory Queue] Job Error [${queueName}]:`, err));
        }
        else {
            console.warn(`[In-Memory Queue] No worker registered for queue: ${queueName}`);
        }
    }
}
class MemoryWorker {
    bullWorker = null;
    constructor(queueName, handler) {
        const connection = getBullMqConnection();
        if (connection) {
            const drainDelay = Math.max(5, Number(process.env.BULLMQ_DRAIN_DELAY_SEC || 30));
            const stalledInterval = Math.max(30_000, Number(process.env.BULLMQ_STALLED_INTERVAL_MS || 300_000));
            this.bullWorker = new BullWorker(queueName, async (job) => handler(job), {
                connection: connection,
                drainDelay,
                stalledInterval,
                lockDuration: 60_000,
            });
            this.bullWorker.on('failed', (job, err) => {
                console.error(`[BullMQ Worker] Job failed [${queueName}:${job?.id}]:`, err?.message || err);
            });
        }
        else {
            MemoryQueue.workers.set(queueName, handler);
        }
    }
}
export function getQueueHealth() {
    const connection = getBullMqConnection();
    return {
        mode: connection ? 'bullmq' : 'memory',
        queues: Array.from(registeredQueues),
        pendingInMemoryTimers: MemoryQueue.timers.size,
    };
}
export { MemoryQueue as Queue, MemoryWorker as Worker };
//# sourceMappingURL=memoryQueue.js.map