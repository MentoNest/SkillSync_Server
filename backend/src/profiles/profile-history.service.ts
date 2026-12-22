import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProfileHistory } from './entities/profile-history.entity';

@Injectable()
export class ProfileHistoryService {
  constructor(
    @InjectRepository(ProfileHistory)
    private readonly history: Repository<ProfileHistory>,
  ) {}

  findForUser(userId: string): Promise<ProfileHistory[]> {
    return this.history.find({
      where: { userId },
      order: { changedAt: 'DESC', id: 'DESC' },
    });
  }
}
