import { HealthService } from './health.service';

describe('HealthService', () => {
  const dataSource = { query: jest.fn() };
  const redis = { client: { ping: jest.fn() } };
  const service = new HealthService(dataSource as never, redis as never);

  beforeEach(() => {
    jest.clearAllMocks();
    dataSource.query.mockResolvedValue([{ '?column?': 1 }]);
    redis.client.ping.mockResolvedValue('PONG');
  });

  it('reports liveness without touching dependencies', () => {
    const result = service.liveness();
    expect(result).toMatchObject({
      status: 'ok',
      service: 'skillsync-api',
      version: expect.any(String),
      uptimeSeconds: expect.any(Number),
    });
    expect(dataSource.query).not.toHaveBeenCalled();
    expect(redis.client.ping).not.toHaveBeenCalled();
  });

  it('reports ready when PostgreSQL and Redis respond', async () => {
    const result = await service.readiness();
    expect(result.status).toBe('ok');
    expect(result.services.database.status).toBe('up');
    expect(result.services.redis.status).toBe('up');
    expect(result.services.database.latencyMs).toBeGreaterThanOrEqual(0);
    expect(dataSource.query).toHaveBeenCalledWith('SELECT 1');
    expect(redis.client.ping).toHaveBeenCalled();
  });

  it('reports degraded readiness when a dependency fails', async () => {
    dataSource.query.mockRejectedValueOnce(new Error('connection refused'));
    const result = await service.readiness();
    expect(result.status).toBe('error');
    expect(result.services.database.status).toBe('down');
    expect(result.services.redis.status).toBe('up');
  });

  it('reports redis downtime independently', async () => {
    redis.client.ping.mockRejectedValueOnce(new Error('redis down'));
    const result = await service.readiness();
    expect(result.status).toBe('error');
    expect(result.services.database.status).toBe('up');
    expect(result.services.redis.status).toBe('down');
  });

  it('treats a hanging dependency as down after the timeout', async () => {
    jest.useFakeTimers();
    dataSource.query.mockReturnValueOnce(new Promise(() => undefined));
    const pending = service.readiness();
    await jest.advanceTimersByTimeAsync(2_000);
    const result = await pending;
    expect(result.services.database.status).toBe('down');
    expect(result.status).toBe('error');
    jest.useRealTimers();
  });
});
