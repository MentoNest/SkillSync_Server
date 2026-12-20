import { AuditService } from './audit.service';

describe('AuditService', () => {
  const repository = {
    create: jest.fn((value: Record<string, unknown>) => value),
    save: jest.fn(async (value: Record<string, unknown>) => ({ id: 'log-1', ...value })),
  };
  const service = new AuditService(repository as never);

  beforeEach(() => jest.clearAllMocks());

  it('persists an audit entry with all fields', async () => {
    const result = await service.record({
      action: 'user.suspended',
      actorId: 'admin-1',
      targetId: 'user-2',
      metadata: { reason: 'fraud' },
    });

    expect(repository.create).toHaveBeenCalledWith({
      action: 'user.suspended',
      actorId: 'admin-1',
      targetId: 'user-2',
      metadata: { reason: 'fraud' },
    });
    expect(result).toMatchObject({ id: 'log-1', action: 'user.suspended' });
  });

  it('normalizes omitted audit fields to null', async () => {
    await service.record({ action: 'auth.logout' });

    expect(repository.create).toHaveBeenCalledWith({
      action: 'auth.logout',
      actorId: null,
      targetId: null,
      metadata: null,
    });
  });

  it('propagates repository failures', async () => {
    repository.save.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(service.record({ action: 'auth.login.success' })).rejects.toThrow(
      'database unavailable',
    );
  });
});
