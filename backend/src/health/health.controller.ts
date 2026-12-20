import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SkipEnvelope } from '../common/response/response.decorators';
import { HealthService, ReadinessResponse } from './health.service';

@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @SkipEnvelope()
  async check(@Res() response: Response): Promise<void> {
    const result = await this.health.readiness();
    this.send(response, result);
  }

  @Get('live')
  @SkipEnvelope()
  live(@Res() response: Response): void {
    response.status(HttpStatus.OK).json(this.health.liveness());
  }

  @Get('ready')
  @SkipEnvelope()
  async ready(@Res() response: Response): Promise<void> {
    const result = await this.health.readiness();
    this.send(response, result);
  }

  private send(response: Response, result: ReadinessResponse): void {
    response
      .status(result.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE)
      .json(result);
  }
}
