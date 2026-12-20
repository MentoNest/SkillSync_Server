import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { SessionStatus } from './entities/session.entity';
import { SessionsService } from './sessions.service';

describe('SessionsService', () => {
  let sessionsRepository: any;
  let mentorProfiles: any;
  let notifications: any;
  let service: SessionsService;

  const mentorId = '11111111-1111-4111-8111-111111111111';
  const menteeId = '22222222-2222-4222-8222-222222222222';
  const sessionId = '33333333-3333-4333-8333-333333333333';
  const futureStart = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  function builder(conflict: unknown = null) {
    const chain: Record<string, jest.Mock> = {};
    for (const method of ['leftJoinAndSelect', 'orderBy', 'skip', 'take', 'where', 'andWhere', 'groupBy']) {
      chain[method] = jest.fn(() => chain);
    }
    chain.getOne = jest.fn().mockResolvedValue(conflict);
    chain.getManyAndCount = jest.fn().mockResolvedValue([[{ id: sessionId }], 1]);
    return chain;
  }

  beforeEach(() => {
    sessionsRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: sessionId, ...value })),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => builder()),
    };
    mentorProfiles = {
      findOne: jest.fn().mockResolvedValue({ userId: mentorId, hourlyRate: '60.00' }),
    };
    notifications = { create: jest.fn().mockResolvedValue({ id: 'notification-1' }) };
    service = new SessionsService(sessionsRepository, mentorProfiles, notifications);
  });

  it('books a pending session, calculates price and notifies the mentor', async () => {
    const result = await service.create(
      { id: menteeId, roles: ['mentee'] },
      { mentorId, startTime: futureStart, durationMinutes: 90, title: 'Rust session' },
    );

    expect(result).toMatchObject({
      id: sessionId,
      mentorId,
      menteeId,
      status: SessionStatus.Pending,
      durationMinutes: 90,
      price: '90.00',
    });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: mentorId, type: 'session_booked' }),
    );
  });

  it('rejects self-booking, past sessions and unknown mentors', async () => {
    await expect(
      service.create(
        { id: mentorId, roles: ['mentor'] },
        { mentorId, startTime: futureStart },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.create(
        { id: menteeId, roles: ['mentee'] },
        { mentorId, startTime: new Date(Date.now() - 1000).toISOString() },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    mentorProfiles.findOne.mockResolvedValueOnce(null);
    await expect(
      service.create(
        { id: menteeId, roles: ['mentee'] },
        { mentorId, startTime: futureStart },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects overlapping sessions for either participant', async () => {
    sessionsRepository.createQueryBuilder.mockReturnValueOnce(
      builder({ id: 'existing', status: SessionStatus.Confirmed }),
    );

    await expect(
      service.create(
        { id: menteeId, roles: ['mentee'] },
        { mentorId, startTime: futureStart, durationMinutes: 60 },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows only the mentor or an admin to confirm a pending session', async () => {
    const pending = {
      id: sessionId,
      mentorId,
      menteeId,
      title: 'Rust session',
      status: SessionStatus.Pending,
      scheduledStart: new Date(futureStart),
    };
    sessionsRepository.findOne.mockResolvedValue(pending);

    await expect(
      service.confirm({ id: menteeId, roles: ['mentee'] }, sessionId),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const confirmed = await service.confirm(
      { id: mentorId, roles: ['mentor'] },
      sessionId,
    );
    expect(confirmed.status).toBe(SessionStatus.Confirmed);
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: menteeId, type: 'session_confirmed' }),
    );
  });

  it('lets a participant cancel and notifies the other party', async () => {
    const pending = {
      id: sessionId,
      mentorId,
      menteeId,
      title: 'Rust session',
      status: SessionStatus.Pending,
    };
    sessionsRepository.findOne.mockResolvedValue(pending);

    const cancelled = await service.cancel(
      { id: menteeId, roles: ['mentee'] },
      sessionId,
      { reason: 'Schedule conflict' },
    );

    expect(cancelled).toMatchObject({
      status: SessionStatus.Cancelled,
      cancelledById: menteeId,
      cancellationReason: 'Schedule conflict',
    });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: mentorId, type: 'session_cancelled' }),
    );
  });

  it('does not allow outsiders to read or cancel a session', async () => {
    sessionsRepository.findOne.mockResolvedValue({
      id: sessionId,
      mentorId,
      menteeId,
      status: SessionStatus.Pending,
    });
    await expect(
      service.cancel({ id: 'outsider', roles: ['mentee'] }, sessionId),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.findOne({ id: 'outsider', roles: ['mentee'] }, sessionId),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists the caller sessions with pagination metadata', async () => {
    const result = await service.list(
      { id: menteeId, roles: ['mentee'] },
      { page: 1, limit: 10, upcoming: 'true' },
    );
    expect(result.meta).toMatchObject({ page: 1, limit: 10, total: 1 });
    expect(sessionsRepository.createQueryBuilder).toHaveBeenCalled();
  });

  it('marks confirmed sessions completed and rejects invalid transitions', async () => {
    sessionsRepository.findOne.mockResolvedValue({
      id: sessionId,
      mentorId,
      menteeId,
      title: 'Rust session',
      status: SessionStatus.Pending,
    });
    await expect(
      service.complete({ id: mentorId, roles: ['mentor'] }, sessionId),
    ).rejects.toBeInstanceOf(ConflictException);

    sessionsRepository.findOne.mockResolvedValue({
      id: sessionId,
      mentorId,
      menteeId,
      title: 'Rust session',
      status: SessionStatus.Confirmed,
    });
    const result = await service.complete(
      { id: mentorId, roles: ['mentor'] },
      sessionId,
    );
    expect(result.status).toBe(SessionStatus.Completed);
  });
});
