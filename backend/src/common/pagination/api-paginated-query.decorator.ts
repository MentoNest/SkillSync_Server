import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';
import { defaultMaxLimit, DEFAULT_PAGE_SIZE } from './pagination.service';

/** Documents `page` and `limit` on a list endpoint in Swagger. */
export function ApiPaginatedQuery() {
  return applyDecorators(
    ApiQuery({
      name: 'page',
      required: false,
      type: Number,
      example: 1,
      description: 'Page number, starting at 1',
    }),
    ApiQuery({
      name: 'limit',
      required: false,
      type: Number,
      example: DEFAULT_PAGE_SIZE,
      description: `Items per page (default ${DEFAULT_PAGE_SIZE}, max ${defaultMaxLimit()})`,
    }),
  );
}
