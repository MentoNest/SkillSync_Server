import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from '../common/auth/auth-user';
import { NotificationsService } from '../notifications/notifications.service';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import {
  CancelSessionDto,
  CreateSessionDto,
  ListSessionsQueryDto,
  UpdateSessionDto,
} from './dto/session.dto';
import {
  ACTIVE_SESSION_STATUSES,
  Session,
  SessionStatus,
} from './entities/session.entity';

type SessionActor = Pick<AuthUser, 'id' | 'roles'>;

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(Session)
    private readonly sessions: Repository<Session>,
    @InjectRepository(MentorProfile)
    private readonly mentorProfiles: Repository<MentorProfile>,
    private readonly notifications: NotificationsService,
  ) {}

  async create(actor: SessionActor, dto: CreateSessionDto): Promise<Session> {
    if (dto.mentorId === actor.id) {
      throw new BadRequestException('You cannot book a session with yourself');
    }

    const profile = await this.mentorProfiles.findOne({
      where: { userId: dto.mentorId },
    });
    if (!profile) throw new NotFoundException('Mentor not found');

    const startRaw = dto.startTime ?? dto.scheduledStart ?? dto.scheduledAt;
    if (!startRaw) throw new BadRequestException('startTime is required');
    const start = new Date(startRaw);
    if (Number.isNaN(start.getTime())) {
      throw new BadRequestException('startTime must be a valid ISO 8601 date');
    }
    if (start.getTime() <= Date.now()) {
      throw new BadRequestException('Session start time must be in the future');
    }

    const endRaw = dto.endTime ?? dto.scheduledEnd;
    const end = endRaw ? new Date(endRaw) : null;
    if (endRaw && (!end || Number.isNaN(end.getTime()))) {
      throw new BadRequestException('endTime must be a valid ISO 8601 date');
    }
    const durationMinutes = end
      ? Math.round((end.getTime() - start.getTime()) / 60_000)
      : (dto.durationMinutes ?? dto.duration ?? 60);
    if (durationMinutes < 15 || durationMinutes > 480) {
      throw new BadRequestException('Session duration must be between 15 and 480 minutes');
    }
    const scheduledEnd = end ?? new Date(start.getTime() + durationMinutes * 60_000);
    if (scheduledEnd.getTime() <= start.getTime()) {
      throw new BadRequestException('Session end time must be after start time');
    }

    await this.assertNoConflict(dto.mentorId, actor.id, start, scheduledEnd);

    const price = ((Number(profile.hourlyRate) * durationMinutes) / 60).toFixed(2);
    const created = this.sessions.create({
      mentorId: dto.mentorId,
      menteeId: actor.id,
      title: dto.title ?? 'Mentoring session',
      description: dto.description ?? null,
      scheduledStart: start,
      scheduledEnd,
      durationMinutes,
      timezone: dto.timezone ?? 'UTC',
      status: SessionStatus.Pending,
      meetingUrl: dto.meetingUrl ?? dto.meetingLink ?? null,
      notes: dto.notes ?? null,
      price,
    });
    const saved = await this.sessions.save(created);

    await this.notifications.create({
      userId: dto.mentorId,
      type: 'session_booked',
      title: 'New session request',
      body: `You have a new session request for ${start.toISOString()}.`,
      data: { sessionId: saved.id },
    });

    return saved;
  }

  async list(actor: SessionActor, query: ListSessionsQueryDto = {}) {
    const page = Math.max(1, Math.floor(query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(query.limit ?? 20)));
    const builder = this.sessions
      .createQueryBuilder('session')
      .leftJoinAndSelect('session.mentor', 'mentor')
      .leftJoinAndSelect('session.mentee', 'mentee')
      .orderBy('session.scheduledStart', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    const isAdmin = actor.roles.includes('admin');
    if (!(isAdmin && query.all === 'true')) {
      builder.where('(session.mentorId = :userId OR session.menteeId = :userId)', {
        userId: actor.id,
      });
    }
    if (query.status) {
      builder.andWhere('session.status = :status', { status: query.status });
    }
    if (query.from) {
      builder.andWhere('session.scheduledStart >= :from', { from: new Date(query.from) });
    }
    if (query.to) {
      builder.andWhere('session.scheduledStart <= :to', { to: new Date(query.to) });
    }
    if (query.upcoming === 'true') {
      builder
        .andWhere('session.scheduledStart >= :now', { now: new Date() })
        .andWhere('session.status IN (:...activeStatuses)', {
          activeStatuses: ACTIVE_SESSION_STATUSES,
        });
    }

    const [data, total] = await builder.getManyAndCount();
    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNext: page * limit < total,
        hasPrev: page > 1,
      },
    };
  }

  async findOne(actor: SessionActor, id: string): Promise<Session> {
    const session = await this.sessions.findOne({
      where: { id },
      relations: { mentor: true, mentee: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    this.assertCanView(actor, session);
    return session;
  }

  async reschedule(
    actor: SessionActor,
    id: string,
    dto: UpdateSessionDto,
  ): Promise<Session> {
    const session = await this.getManageable(actor, id);
    if (!ACTIVE_SESSION_STATUSES.includes(session.status)) {
      throw new ConflictException('Only pending or confirmed sessions can be rescheduled');
    }

    const startRaw = dto.startTime ?? dto.scheduledStart ?? dto.scheduledAt;
    const start = startRaw ? new Date(startRaw) : session.scheduledStart;
    if (Number.isNaN(start.getTime())) {
      throw new BadRequestException('startTime must be a valid ISO 8601 date');
    }
    if (startRaw && start.getTime() <= Date.now()) {
      throw new BadRequestException('Session start time must be in the future');
    }

    const endRaw = dto.endTime ?? dto.scheduledEnd;
    let scheduledEnd: Date;
    if (endRaw) {
      scheduledEnd = new Date(endRaw);
      if (Number.isNaN(scheduledEnd.getTime())) {
        throw new BadRequestException('endTime must be a valid ISO 8601 date');
      }
    } else {
      const duration = dto.durationMinutes ?? dto.duration ?? session.durationMinutes;
      scheduledEnd = new Date(start.getTime() + duration * 60_000);
    }
    const durationMinutes = Math.round(
      (scheduledEnd.getTime() - start.getTime()) / 60_000,
    );
    if (durationMinutes < 15 || durationMinutes > 480) {
      throw new BadRequestException('Session duration must be between 15 and 480 minutes');
    }

    await this.assertNoConflict(
      session.mentorId,
      session.menteeId,
      start,
      scheduledEnd,
      session.id,
    );

    session.scheduledStart = start;
    session.scheduledEnd = scheduledEnd;
    session.durationMinutes = durationMinutes;
    if (dto.title !== undefined) session.title = dto.title;
    if (dto.description !== undefined) session.description = dto.description;
    if (dto.notes !== undefined) session.notes = dto.notes;
    if (dto.timezone !== undefined) session.timezone = dto.timezone;
    const meetingUrl = dto.meetingUrl ?? dto.meetingLink;
    if (meetingUrl !== undefined) session.meetingUrl = meetingUrl;

    const saved = await this.sessions.save(session);
    const recipient = actor.id === session.mentorId ? session.menteeId : session.mentorId;
    await this.notifications.create({
      userId: recipient,
      type: 'session_rescheduled',
      title: 'Session rescheduled',
      body: `Session ${session.title} was moved to ${start.toISOString()}.`,
      data: { sessionId: session.id },
    });
    return saved;
  }

  async confirm(actor: SessionActor, id: string): Promise<Session> {
    const session = await this.getManageable(actor, id, true);
    if (session.status !== SessionStatus.Pending) {
      throw new ConflictException('Only pending sessions can be confirmed');
    }
    session.status = SessionStatus.Confirmed;
    const saved = await this.sessions.save(session);
    await this.notifications.create({
      userId: session.menteeId,
      type: 'session_confirmed',
      title: 'Session confirmed',
      body: `${session.title} has been confirmed for ${session.scheduledStart.toISOString()}.`,
      data: { sessionId: session.id },
    });
    return saved;
  }

  async cancel(
    actor: SessionActor,
    id: string,
    dto: CancelSessionDto = {},
  ): Promise<Session> {
    const session = await this.getManageable(actor, id);
    if (
      session.status === SessionStatus.Cancelled ||
      session.status === SessionStatus.Completed
    ) {
      throw new ConflictException('Session can no longer be cancelled');
    }
    session.status = SessionStatus.Cancelled;
    session.cancelledById = actor.id;
    session.cancellationReason = dto.reason ?? null;
    const saved = await this.sessions.save(session);
    const recipient = actor.id === session.mentorId ? session.menteeId : session.mentorId;
    await this.notifications.create({
      userId: recipient,
      type: 'session_cancelled',
      title: 'Session cancelled',
      body: `${session.title} was cancelled${dto.reason ? `: ${dto.reason}` : '.'}`,
      data: { sessionId: session.id },
    });
    return saved;
  }

  async complete(actor: SessionActor, id: string): Promise<Session> {
    const session = await this.getManageable(actor, id, true);
    if (session.status !== SessionStatus.Confirmed) {
      throw new ConflictException('Only confirmed sessions can be completed');
    }
    session.status = SessionStatus.Completed;
    const saved = await this.sessions.save(session);
    await this.notifications.create({
      userId: session.menteeId,
      type: 'session_completed',
      title: 'Session completed',
      body: `${session.title} has been marked as completed.`,
      data: { sessionId: session.id },
    });
    return saved;
  }

  private async getManageable(
    actor: SessionActor,
    id: string,
    mentorOnly = false,
  ): Promise<Session> {
    const session = await this.sessions.findOne({ where: { id } });
    if (!session) throw new NotFoundException('Session not found');
    const isAdmin = actor.roles.includes('admin');
    const isMentor = session.mentorId === actor.id;
    const isMentee = session.menteeId === actor.id;
    if (!isAdmin && !isMentor && !(isMentee && !mentorOnly)) {
      throw new ForbiddenException('You are not allowed to manage this session');
    }
    return session;
  }

  private assertCanView(actor: SessionActor, session: Session): void {
    const allowed =
      session.mentorId === actor.id ||
      session.menteeId === actor.id ||
      actor.roles.includes('admin');
    if (!allowed) throw new ForbiddenException('You are not a participant in this session');
  }

  private async assertNoConflict(
    mentorId: string,
    menteeId: string,
    start: Date,
    end: Date,
    excludeId?: string,
  ): Promise<void> {
    const builder = this.sessions
      .createQueryBuilder('session')
      .where('session.status IN (:...statuses)', {
        statuses: ACTIVE_SESSION_STATUSES,
      })
      .andWhere('(session.mentorId IN (:...userIds) OR session.menteeId IN (:...userIds))', {
        userIds: [mentorId, menteeId],
      })
      .andWhere('session.scheduledStart < :end AND session.scheduledEnd > :start', {
        start,
        end,
      });
    if (excludeId) {
      builder.andWhere('session.id != :excludeId', { excludeId });
    }
    const conflict = await builder.getOne();
    if (conflict) {
      throw new ConflictException('The selected time overlaps with another session');
    }
  }
}
