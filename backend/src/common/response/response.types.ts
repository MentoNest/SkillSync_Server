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

export interface ErrorEnvelope {
  success: false;
  statusCode: number;
  error: string;
  message: string;
  timestamp: string;
  path: string;
  requestId: string | null;
  errors?: Array<{ field: string; errors: string[] }>;
}
