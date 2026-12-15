import { isRedisConnected } from './redis.js';
import { isSocketActive } from '../socket.js';
import { getQueueHealth } from './memoryQueue.js';

const DURATION_BUCKETS_MS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 15000];

const httpRequestCounts = new Map<string, number>();
const httpDurationBuckets = new Map<string, number[]>();
const httpDurationSums = new Map<string, number>();
const httpDurationCounts = new Map<string, number>();
const authEvents = new Map<string, number>();
const outboxEvents = new Map<string, number>();

function escapeLabelValue(val: string): string {
  return String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function normalizeRouteLabel(path: string): string {
  const clean = path.split('?')[0] || '/';
  // Collapse UUIDs and numeric IDs to keep metric cardinality bounded
  return clean
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:num');
}

export function observeHttpRequest(
  method: string,
  path: string,
  statusCode: number,
  durationMs: number
): void {
  const route = normalizeRouteLabel(path);
  const statusClass = `${Math.floor(statusCode / 100)}xx`;
  const key = `${method.toUpperCase()}|${route}|${statusClass}`;

  httpRequestCounts.set(key, (httpRequestCounts.get(key) || 0) + 1);

  const histKey = `${method.toUpperCase()}|${route}`;
  let buckets = httpDurationBuckets.get(histKey);
  if (!buckets) {
    buckets = new Array(DURATION_BUCKETS_MS.length + 1).fill(0);
    httpDurationBuckets.set(histKey, buckets);
  }
  for (let i = 0; i < DURATION_BUCKETS_MS.length; i += 1) {
    if (durationMs <= DURATION_BUCKETS_MS[i]) {
      buckets[i] += 1;
    }
  }
  buckets[DURATION_BUCKETS_MS.length] += 1; // +Inf bucket

  httpDurationSums.set(histKey, (httpDurationSums.get(histKey) || 0) + durationMs);
  httpDurationCounts.set(histKey, (httpDurationCounts.get(histKey) || 0) + 1);
}

export function incAuthMetric(event: string, outcome: string): void {
  const key = `${event}|${outcome}`;
  authEvents.set(key, (authEvents.get(key) || 0) + 1);
}

export function incOutboxMetric(topic: string, status: string): void {
  const key = `${topic}|${status}`;
  outboxEvents.set(key, (outboxEvents.get(key) || 0) + 1);
}

export function renderPrometheusMetrics(): string {
  const lines: string[] = [];

  lines.push('# HELP tastifyy_http_requests_total Total HTTP requests handled by Tastifyy API');
  lines.push('# TYPE tastifyy_http_requests_total counter');
  for (const [key, count] of httpRequestCounts.entries()) {
    const [method, route, statusClass] = key.split('|');
    lines.push(
      `tastifyy_http_requests_total{method="${escapeLabelValue(method)}",route="${escapeLabelValue(route)}",status_class="${escapeLabelValue(statusClass)}"} ${count}`
    );
  }

  lines.push('# HELP tastifyy_http_request_duration_ms HTTP request latency histogram in milliseconds');
  lines.push('# TYPE tastifyy_http_request_duration_ms histogram');
  for (const [histKey, buckets] of httpDurationBuckets.entries()) {
    const [method, route] = histKey.split('|');
    const baseLabels = `method="${escapeLabelValue(method)}",route="${escapeLabelValue(route)}"`;
    for (let i = 0; i < DURATION_BUCKETS_MS.length; i += 1) {
      lines.push(`tastifyy_http_request_duration_ms_bucket{${baseLabels},le="${DURATION_BUCKETS_MS[i]}"} ${buckets[i]}`);
    }
    lines.push(`tastifyy_http_request_duration_ms_bucket{${baseLabels},le="+Inf"} ${buckets[DURATION_BUCKETS_MS.length]}`);
    lines.push(`tastifyy_http_request_duration_ms_sum{${baseLabels}} ${(httpDurationSums.get(histKey) || 0).toFixed(2)}`);
    lines.push(`tastifyy_http_request_duration_ms_count{${baseLabels}} ${httpDurationCounts.get(histKey) || 0}`);
  }

  lines.push('# HELP tastifyy_auth_events_total Authentication security events');
  lines.push('# TYPE tastifyy_auth_events_total counter');
  for (const [key, count] of authEvents.entries()) {
    const [event, outcome] = key.split('|');
    lines.push(
      `tastifyy_auth_events_total{event="${escapeLabelValue(event)}",outcome="${escapeLabelValue(outcome)}"} ${count}`
    );
  }

  lines.push('# HELP tastifyy_outbox_events_total Transactional outbox relay events');
  lines.push('# TYPE tastifyy_outbox_events_total counter');
  for (const [key, count] of outboxEvents.entries()) {
    const [topic, status] = key.split('|');
    lines.push(
      `tastifyy_outbox_events_total{topic="${escapeLabelValue(topic)}",status="${escapeLabelValue(status)}"} ${count}`
    );
  }

  const queueHealth = getQueueHealth();
  lines.push('# HELP tastifyy_process_uptime_seconds Process uptime in seconds');
  lines.push('# TYPE tastifyy_process_uptime_seconds gauge');
  lines.push(`tastifyy_process_uptime_seconds ${Math.round(process.uptime())}`);

  lines.push('# HELP tastifyy_process_resident_memory_bytes Resident set size in bytes');
  lines.push('# TYPE tastifyy_process_resident_memory_bytes gauge');
  lines.push(`tastifyy_process_resident_memory_bytes ${process.memoryUsage().rss}`);

  lines.push('# HELP tastifyy_redis_connected Whether external Redis is connected (1 or 0)');
  lines.push('# TYPE tastifyy_redis_connected gauge');
  lines.push(`tastifyy_redis_connected ${isRedisConnected() ? 1 : 0}`);

  lines.push('# HELP tastifyy_socket_active Whether Socket.IO server is active (1 or 0)');
  lines.push('# TYPE tastifyy_socket_active gauge');
  lines.push(`tastifyy_socket_active ${isSocketActive() ? 1 : 0}`);

  lines.push('# HELP tastifyy_queue_pending_timers Pending in-memory queue timers');
  lines.push('# TYPE tastifyy_queue_pending_timers gauge');
  lines.push(`tastifyy_queue_pending_timers ${queueHealth.pendingInMemoryTimers}`);

  return `${lines.join('\n')}\n`;
}
