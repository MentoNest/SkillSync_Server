import { DataSource, UpdateEvent } from 'typeorm';
import { ProfileHistory } from './entities/profile-history.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { ProfileHistoryContext } from './profile-history-context';
import { ProfileHistorySubscriber } from './profile-history.subscriber';

describe('ProfileHistorySubscriber', () => {
  function setup() {
    const dataSource = { subscribers: [] };
    const context = new ProfileHistoryContext();
    const subscriber = new ProfileHistorySubscriber(
      dataSource as unknown as DataSource,
      context,
    );
    const insert = jest.fn();
    const event = {
      entity: {
        id: 'profile-1',
        userId: 'user-1',
        bio: 'Updated bio',
        skills: ['nestjs'],
        verificationNotes: 'New private note',
        updatedAt: new Date(),
      },
      databaseEntity: {
        id: 'profile-1',
        userId: 'user-1',
        bio: 'Original bio',
        skills: ['nestjs'],
        verificationNotes: 'Old private note',
        updatedAt: new Date(0),
      },
      metadata: {
        target: MentorProfile,
        columns: [
          'id',
          'userId',
          'bio',
          'skills',
          'verificationNotes',
          'updatedAt',
        ].map((propertyName) => ({ propertyName })),
      },
      manager: { insert },
    } as unknown as UpdateEvent<MentorProfile>;
    return { dataSource, context, subscriber, event, insert };
  }

  it('records changed fields, actor, reason, and redacts sensitive values', async () => {
    const { context, subscriber, event, insert } = setup();

    await context.run(
      { changedBy: 'admin-1', changeReason: 'admin_edit' },
      () => subscriber.beforeUpdate(event),
    );

    expect(insert).toHaveBeenCalledWith(
      ProfileHistory,
      expect.arrayContaining([
        expect.objectContaining({
          userId: 'user-1',
          profileId: 'profile-1',
          profileType: 'mentor',
          fieldName: 'bio',
          oldValue: { value: 'Original bio' },
          newValue: { value: 'Updated bio' },
          changedBy: 'admin-1',
          changeReason: 'admin_edit',
        }),
        expect.objectContaining({
          fieldName: 'verificationNotes',
          oldValue: { value: '[REDACTED]' },
          newValue: { value: '[REDACTED]' },
        }),
      ]),
    );
    const entries = insert.mock.calls[0][1] as ProfileHistory[];
    expect(entries).toHaveLength(2);
  });

  it('uses the system actor when no request context exists', async () => {
    const { subscriber, event, insert } = setup();

    await subscriber.beforeUpdate(event);

    expect(insert).toHaveBeenCalledWith(
      ProfileHistory,
      expect.arrayContaining([
        expect.objectContaining({
          changedBy: 'system',
          changeReason: 'system',
        }),
      ]),
    );
  });

  it('registers itself with the data source', () => {
    const { dataSource, subscriber } = setup();

    subscriber.onModuleInit();
    subscriber.onModuleInit();

    expect(dataSource.subscribers).toEqual([subscriber]);
  });
});
