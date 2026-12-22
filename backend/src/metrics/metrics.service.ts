import { Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';

@Injectable()
export class MetricsService implements OnModuleDestroy {
  private readonly registry = new Registry();
  private readonly stopDefaultMetrics: () => void;
  private readonly httpRequests: Counter<'method' | 'route' | 'status_code'>;
  private readonly httpDuration: Histogram<'method' | 'route' | 'status_code'>;
  private readonly inFlight: Gauge<'method'>;

  constructor() {
    this.stopDefaultMetrics = collectDefaultMetrics({ register: this.registry });

    new Gauge({
      name: 'skillsync_info',
      help: 'SkillSync API build information',
      labelNames: ['version'],
      registers: [this.registry],
    }).set({ version: process.env.APP_VERSION ?? '1.0.0' }, 1);

    this.httpRequests = new Counter({
      name: 'http_requests_total',
      help: 'Total number of HTTP requests',
      labelNames: ['method', 'route', 'status_code'],
      registers: [this.registry],
    });
    this.httpDuration = new Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request duration in seconds',
      labelNames: ['method', 'route', 'status_code'],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });
    this.inFlight = new Gauge({
      name: 'http_requests_in_flight',
      help: 'Number of HTTP requests currently being processed',
      labelNames: ['method'],
      registers: [this.registry],
    });
  }

  startRequest(method: string): void {
    this.inFlight.inc({ method });
  }

  observeRequest(
    method: string,
    route: string,
    statusCode: number,
    durationMs: number,
  ): void {
    this.inFlight.dec({ method });
    const labels = { method, route, status_code: String(statusCode) };
    this.httpRequests.inc(labels);
    this.httpDuration.observe(labels, Math.max(0, durationMs) / 1000);
  }

  render(): Promise<string> {
    return this.registry.metrics();
  }

  get contentType(): string {
    return this.registry.contentType;
  }

  onModuleDestroy(): void {
    this.stopDefaultMetrics();
  }
}
