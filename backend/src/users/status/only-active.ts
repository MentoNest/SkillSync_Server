import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { UserStatus } from '../enums/user-status.enum';

/** Public queries use this so non-active users never show up. */
export function onlyActiveUsers<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  alias: string,
): SelectQueryBuilder<T> {
  return qb.andWhere(`${alias}.status = :activeStatus`, {
    activeStatus: UserStatus.Active,
  });
}
