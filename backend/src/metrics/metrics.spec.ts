import { MetricsMiddleware } from './metrics.middleware';
import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  let service: MetricsService;

  beforeEach(() => {
    service = new MetricsService();
  });

  afterEach(() => service.onModuleDestroy());

  it('exposes Prometheus default and custom process metrics', async () => {
    const rendered = await service.render();
    expect(service.contentType).toContain('text/plain');
    expect(rendered).toContain('process_cpu_user_seconds_total');
    expect(rendered).toContain('skillsync_info');
    expect(rendered).toContain('http_requests_total');
    expect(rendered).toContain('http_request_duration_seconds');
    expect(rendered).toContain('http_requests_in_flight');
  });

  it('records HTTP request count, latency and in-flight requests', async () => {
    service.startRequest('GET');
    service.observeRequest('GET', '/health', 200, 25);

    const rendered = await service.render();
    expect(rendered).toContain(
      'http_requests_total{method="GET",route="/health",status_code="200"} 1',
    );
    expect(rendered).toContain(
      'http_request_duration_seconds_count{method="GET",route="/health",status_code="200"} 1',
    );
    expect(rendered).toContain('http_requests_in_flight{method="GET"} 0');
  });
});

describe('MetricsMiddleware', () => {
  it('finishes tracking once for normal and aborted responses', () => {
    const metrics = {
      startRequest: jest.fn(),
      observeRequest: jest.fn(),
    };
    const middleware = new MetricsMiddleware(metrics as never);
    const listeners: Record<string, () => void> = {};
    const response = {
      statusCode: 201,
      once: jest.fn((event: string, handler: () => void) => {
        listeners[event] = handler;
      }),
    };
    const request = { method: 'POST', route: { path: '/user/profile' } };
    const next = jest.fn();

    middleware.use(request as never, response as never, next);
    expect(next).toHaveBeenCalled();
    expect(metrics.startRequest).toHaveBeenCalledWith('POST');

    listeners.finish();
    listeners.close();

    expect(metrics.observeRequest).toHaveBeenCalledTimes(1);
    expect(metrics.observeRequest).toHaveBeenCalledWith(
      'POST',
      '/user/profile',
      201,
      expect.any(Number),
    );
  });
});
