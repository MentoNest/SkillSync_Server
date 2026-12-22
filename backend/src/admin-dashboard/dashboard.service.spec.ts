import { DashboardService } from './dashboard.service';
import { SessionStatus } from '../sessions/entities/session.entity';
import { UserStatus } from '../users/enums/user-status.enum';

describe('DashboardService', () => {
  let users: any;
  let mentors: any;
  let mentees: any;
  let sessions: any;
  let service: DashboardService;

  beforeEach(() => {
    users = {
      count: jest.fn(async (options?: { where?: Record<string, unknown> }) => {
        if (!options) return 10;
        const where = options.where ?? {};
        if (where.status === UserStatus.Active) return 7;
        if (where.status === UserStatus.PendingVerification) return 1;
        if (where.status === UserStatus.Suspended) return 1;
        if (where.createdAt) return 2;
        return 9;
      }),
      createQueryBuilder: jest.fn(() => ({
        withDeleted: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(1),
      })),
      find: jest.fn().mockResolvedValue([
        {
          id: 'u1',
          walletAddress: 'GABC',
          username: 'ada',
          displayName: 'Ada',
          status: UserStatus.Active,
          createdAt: new Date(),
        },
      ]),
      query: jest.fn().mockResolvedValue([{ date: '2026-01-01', count: '3' }]),
    };
    mentors = {
      count: jest.fn(async (options?: { where?: Record<string, unknown> }) =>
        options?.where ? 3 : 5,
      ),
    };
    mentees = { count: jest.fn().mockResolvedValue(4) };

    const sessionStatusBuilder = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([
        { status: SessionStatus.Pending, count: '2' },
        { status: SessionStatus.Confirmed, count: '4' },
        { status: SessionStatus.Completed, count: '5' },
        { status: SessionStatus.Cancelled, count: '1' },
      ]),
      getRawOne: jest.fn().mockResolvedValue({ total: '750.50' }),
    };
    sessions = {
      count: jest.fn(async (options?: { where?: Record<string, unknown> }) => {
        if (!options) return 12;
        if (options.where) return 4;
        return 12;
      }),
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn(() => sessionStatusBuilder),
    };
    service = new DashboardService(users, mentors, mentees, sessions);
  });

  it('aggregates user, mentor, session and revenue metrics', async () => {
    const stats = await service.getStats();

    expect(stats).toEqual({
      users: {
        total: 10,
        active: 7,
        pending: 1,
        suspended: 1,
        deleted: 1,
        newLast7Days: 2,
      },
      mentors: { total: 5, verified: 3 },
      mentees: { total: 4 },
      sessions: {
        total: 12,
        pending: 2,
        confirmed: 4,
        cancelled: 1,
        completed: 5,
        upcoming: 4,
        completionRate: 41.67,
      },
      revenue: { total: 750.5 },
    });
  });

  it('fills missing days in the user growth series', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-03T12:00:00Z'));
    const growth = await service.getUserGrowth(3);
    jest.useRealTimers();

    expect(growth).toEqual([
      { date: '2026-01-01', count: 3 },
      { date: '2026-01-02', count: 0 },
      { date: '2026-01-03', count: 0 },
    ]);
  });

  it('returns recent users without sensitive fields and recent sessions', async () => {
    const recent = await service.getRecent(5);
    expect(recent.users[0]).not.toHaveProperty('email');
    expect(sessions.find).toHaveBeenCalledWith(
      expect.objectContaining({ take: 5 }),
    );
  });
});
