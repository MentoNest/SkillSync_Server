import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { SlidingWindowService } from './sliding-window.service';
import { THROTTLE_KEY, ThrottleOptions } from './throttle.decorator';

type ThrottledRequest = Request & { user?: { id: string } };

export function readDefaults(env: NodeJS.ProcessEnv = process.env) {
  return {
    authenticated: {
      limit: Number(env.THROTTLE_AUTH_LIMIT ?? 100),
      ttl: Number(env.THROTTLE_TTL_SECONDS ?? 60),
    },
    anonymous: {
      limit: Number(env.THROTTLE_ANON_LIMIT ?? 20),
      ttl: Number(env.THROTTLE_TTL_SECONDS ?? 60),
    },
    trustedIps: (env.THROTTLE_TRUSTED_IPS ?? '')
      .split(',')
      .map((ip) => ip.trim())
      .filter(Boolean),
  };
}

@Injectable()
export class ThrottlerGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly window: SlidingWindowService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<ThrottledRequest>();
    const response = http.getResponse<Response>();
    const defaults = readDefaults();

    if (request.ip && defaults.trustedIps.includes(request.ip)) return true;

    // Per-user tracking when a user is attached (more accurate), IP otherwise.
    const tracker = request.user
      ? `user:${request.user.id}`
      : `ip:${request.ip ?? 'unknown'}`;
    const options =
      this.reflector.getAllAndOverride<ThrottleOptions | undefined>(
        THROTTLE_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? (request.user ? defaults.authenticated : defaults.anonymous);

    const route = `${context.getClass().name}.${context.getHandler().name}`;
    const result = await this.window.hit(
      `throttle:${route}:${tracker}`,
      options.limit,
      options.ttl,
    );

    response.setHeader('X-RateLimit-Limit', String(options.limit));
    response.setHeader(
      'X-RateLimit-Remaining',
      String(Math.max(0, options.limit - result.count)),
    );

    if (!result.allowed) {
      response.setHeader('Retry-After', String(result.retryAfter));
      throw new HttpException(
        {
          message: 'Too many requests',
          error: 'Too Many Requests',
          code: 'too_many_requests',
          retryAfter: result.retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
