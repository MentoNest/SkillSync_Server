import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import { ProfileChangeReason } from './entities/profile-history.entity';

export interface ProfileHistoryActor {
  changedBy: string;
  changeReason: ProfileChangeReason;
}

const SYSTEM_ACTOR: ProfileHistoryActor = {
  changedBy: 'system',
  changeReason: 'system',
};

@Injectable()
export class ProfileHistoryContext {
  private readonly storage = new AsyncLocalStorage<ProfileHistoryActor>();

  run<T>(actor: ProfileHistoryActor, callback: () => T): T {
    return this.storage.run(actor, callback);
  }

  current(): ProfileHistoryActor {
    return this.storage.getStore() ?? SYSTEM_ACTOR;
  }
}
