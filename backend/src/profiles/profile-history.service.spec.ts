import { Repository } from 'typeorm';
import { ProfileHistory } from './entities/profile-history.entity';
import { ProfileHistoryService } from './profile-history.service';

describe('ProfileHistoryService', () => {
  it('retrieves a user history newest first', async () => {
    const history = {
      find: jest.fn().mockResolvedValue([{ fieldName: 'bio' }]),
    };
    const service = new ProfileHistoryService(
      history as unknown as Repository<ProfileHistory>,
    );

    await expect(service.findForUser('user-1')).resolves.toEqual([
      { fieldName: 'bio' },
    ]);
    expect(history.find).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      order: { changedAt: 'DESC', id: 'DESC' },
    });
  });
});
