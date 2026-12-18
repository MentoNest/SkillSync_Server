import { PaginationMeta } from '../pagination/pagination.types';

export interface SuccessEnvelope<T = unknown> {
  success: true;
  statusCode: number;
  message: string;
  data: T;
  timestamp: string;
  path: string;
  requestId: string | null;
}

export interface ListData<T = unknown> {
  items: T[];
  meta: PaginationMeta | Record<string, unknown>;
  links?: Record<string, string | null>;
}
