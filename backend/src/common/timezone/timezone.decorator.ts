import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/** Reads the Accept-Timezone header (single value). */
export const AcceptTimezone = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const req = ctx.switchToHttp().getRequest<Request>();
    const header = req.headers['accept-timezone'];
    if (Array.isArray(header)) return header[0];
    return header;
  },
);
