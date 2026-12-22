import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { MenteeProfile } from '../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import {
  ACTIVE_SESSION_STATUSES,
  Session,
  SessionStatus,
} from '../sessions/entities/session.entity';
import { User } from '../users/entities/user.entity';
import { UserStatus } from '../users/enums/user-status.enum';

export interface DashboardStats {
  users: {
    total: number;
    active: number;
    pending: number;
    suspended: number;
    deleted: number;
    newLast7Days: number;
  };
  mentors: { total: number; verified: number };
  mentees: { total: number };
  sessions: {
    total: number;
    pending: number;
    confirmed: number;
    cancelled: number;
    completed: number;
    upcoming: number;
    completionRate: number;
  };
  revenue: { total: number };
}

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(MentorProfile)
    private readonly mentors: Repository<MentorProfile>,
    @InjectRepository(MenteeProfile)
    private readonly mentees: Repository<MenteeProfile>,
    @InjectRepository(Session)
    private readonly sessions: Repository<Session>,
  ) {}

  async getStats(): Promise<DashboardStats> {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      active,
      pending,
      suspended,
      mentorsTotal,
      verified,
      menteesTotal,
      totalSessions,
      upcoming,
      newLast7Days,
      statusRows,
      revenueRow,
      deletedRow,
    ] = await Promise.all([
      this.users.count(),
      this.users.count({ where: { status: UserStatus.Active } }),
      this.users.count({ where: { status: UserStatus.PendingVerification } }),
      this.users.count({ where: { status: UserStatus.Suspended } }),
      this.mentors.count(),
      this.mentors.count({ where: { isVerified: true } }),
      this.mentees.count(),
      this.sessions.count(),
      this.sessions.count({
        where: {
          status: In(ACTIVE_SESSION_STATUSES),
          scheduledStart: MoreThanOrEqual(now),
        },
      }),
      this.users.count({ where: { createdAt: MoreThanOrEqual(sevenDaysAgo) } }),
      this.sessionStatusCounts(),
      this.sessions
        .createQueryBuilder('session')
        .select('COALESCE(SUM(session.price), 0)', 'total')
        .where('session.status = :status', { status: SessionStatus.Completed })
        .getRawOne<{ total: string }>(),
      this.users
        .createQueryBuilder('user')
        .withDeleted()
        .where('user.deletedAt IS NOT NULL')
        .getCount(),
    ]);

    const completed = statusRows[SessionStatus.Completed] ?? 0;
    return {
      users: {
        total: totalUsers,
        active,
        pending,
        suspended,
        deleted: deletedRow,
        newLast7Days,
      },
      mentors: { total: mentorsTotal, verified },
      mentees: { total: menteesTotal },
      sessions: {
        total: totalSessions,
        pending: statusRows[SessionStatus.Pending] ?? 0,
        confirmed: statusRows[SessionStatus.Confirmed] ?? 0,
        cancelled: statusRows[SessionStatus.Cancelled] ?? 0,
        completed,
        upcoming,
        completionRate: totalSessions === 0 ? 0 : Number(((completed / totalSessions) * 100).toFixed(2)),
      },
      revenue: { total: Number(revenueRow?.total ?? 0) },
    };
  }

  async getSessionStats() {
    const [total, statuses, durationRow] = await Promise.all([
      this.sessions.count(),
      this.sessionStatusCounts(),
      this.sessions
        .createQueryBuilder('session')
        .select('COALESCE(AVG(session.durationMinutes), 0)', 'averageDurationMinutes')
        .addSelect('COALESCE(SUM(session.price), 0)', 'completedRevenue')
        .where('session.status = :status', { status: SessionStatus.Completed })
        .getRawOne<{ averageDurationMinutes: string; completedRevenue: string }>(),
    ]);

    return {
      total,
      pending: statuses[SessionStatus.Pending] ?? 0,
      confirmed: statuses[SessionStatus.Confirmed] ?? 0,
      cancelled: statuses[SessionStatus.Cancelled] ?? 0,
      completed: statuses[SessionStatus.Completed] ?? 0,
      averageDurationMinutes: Number(durationRow?.averageDurationMinutes ?? 0),
      completedRevenue: Number(durationRow?.completedRevenue ?? 0),
    };
  }

  async getRecent(limit = 10) {
    const take = Math.min(50, Math.max(1, Math.floor(limit)));
    const [users, sessions] = await Promise.all([
      this.users.find({
        order: { createdAt: 'DESC' },
        take,
        select: {
          id: true,
          walletAddress: true,
          username: true,
          displayName: true,
          status: true,
          createdAt: true,
        },
      }),
      this.sessions.find({
        order: { createdAt: 'DESC' },
        take,
        relations: { mentor: true, mentee: true },
      }),
    ]);
    return {
      users: users.map((user) => ({
        id: user.id,
        walletAddress: user.walletAddress,
        username: user.username,
        displayName: user.displayName,
        status: user.status,
        createdAt: user.createdAt,
      })),
      sessions,
    };
  }

  async getUserGrowth(days = 30) {
    const safeDays = Math.min(365, Math.max(1, Math.floor(Number(days) || 30)));
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (safeDays - 1));

    const rows: Array<{ date: string; count: number | string }> = await this.users.query(
      `SELECT TO_CHAR(DATE("createdAt"), 'YYYY-MM-DD') AS date, COUNT(*)::int AS count
       FROM "users"
       WHERE "createdAt" >= $1 AND "deletedAt" IS NULL
       GROUP BY DATE("createdAt")
       ORDER BY DATE("createdAt") ASC`,
      [since],
    );
    const counts = new Map(rows.map((row) => [row.date, Number(row.count)]));
    const series: Array<{ date: string; count: number }> = [];
    for (let i = 0; i < safeDays; i += 1) {
      const date = new Date(since);
      date.setUTCDate(since.getUTCDate() + i);
      const key = date.toISOString().slice(0, 10);
      series.push({ date: key, count: counts.get(key) ?? 0 });
    }
    return series;
  }

  private async sessionStatusCounts(): Promise<Record<SessionStatus, number>> {
    const rows: Array<{ status: SessionStatus; count: string }> = await this.sessions
      .createQueryBuilder('session')
      .select('session.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('session.status')
      .getRawMany();
    const counts: Record<SessionStatus, number> = {
      [SessionStatus.Pending]: 0,
      [SessionStatus.Confirmed]: 0,
      [SessionStatus.Cancelled]: 0,
      [SessionStatus.Completed]: 0,
    };
    for (const row of rows) {
      if (row.status in counts) counts[row.status] = Number(row.count);
    }
    return counts;
  }
}
