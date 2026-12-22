import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { rpc } from '@stellar/stellar-sdk';
import { RedisService } from '../redis/redis.service';
import {
  buildRelayPayload,
  readWebhookUpdatedUrl,
  RelayPayload,
} from './relay-payload';

export const SOROBAN_EVENT_SOURCE = 'SOROBAN_EVENT_SOURCE';
export const RELAY_WEBHOOK_SENDER = 'RELAY_WEBHOOK_SENDER';
export const INDEXER_OPTIONS = 'INDEXER_OPTIONS';

const CURSOR_KEY = 'skillsync:indexer:soroban-cursor';

/** The slice of `rpc.Server` the indexer needs, kept small so it can be faked. */
export interface SorobanEventSource {
  getEvents(
    request: rpc.Server.GetEventsRequest,
  ): Promise<rpc.Api.GetEventsResponse>;
}

/** Delivers a single relay payload to the configured webhook URL. */
export type WebhookSender = (
  url: string,
  payload: RelayPayload,
) => Promise<void>;

export interface IndexerOptions {
  /** Soroban contract whose events are relayed; disables the indexer when unset. */
  contractId?: string;
  /** Ledger to start reading from on the very first run. */
  startLedger: number;
  /** How often to poll for new events, in milliseconds. */
  pollIntervalMs: number;
  /** Maximum events fetched per RPC round-trip. */
  pageLimit: number;
  /** Bootstrap relay endpoint used until a `WebhookUpdated` event arrives. */
  webhookUrl?: string | null;
}

/**
 * Off-chain indexer that reads SkillSync contract events from Soroban RPC and
 * POSTs structured `{ sessionId, eventType, data }` payloads to the relay
 * webhook configured on-chain via `set_webhook`.
 */
@Injectable()
export class IndexerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IndexerService.name);
  private timer?: NodeJS.Timeout;
  private webhookUrl: string | null;
  private cursor: number;
  private polling = false;

  constructor(
    @Inject(SOROBAN_EVENT_SOURCE) private readonly source: SorobanEventSource,
    @Inject(RELAY_WEBHOOK_SENDER) private readonly deliver: WebhookSender,
    @Inject(INDEXER_OPTIONS) private readonly options: IndexerOptions,
    @Optional() private readonly redis?: RedisService,
  ) {
    this.webhookUrl = options.webhookUrl ?? null;
    this.cursor = options.startLedger;
  }

  async onModuleInit(): Promise<void> {
    if (this.redis) {
      const stored = await this.redis.get(CURSOR_KEY);
      if (stored !== null && Number.isInteger(Number(stored))) {
        this.cursor = Number(stored);
      }
    }

    if (!this.options.contractId || this.options.pollIntervalMs <= 0) {
      this.logger.log(
        'Contract event indexer disabled: no contract id configured',
      );
      return;
    }

    this.timer = setInterval(
      () => void this.tick(),
      this.options.pollIntervalMs,
    );
    this.timer.unref();
    await this.tick();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Fetches and relays one page of contract events, advancing the cursor.
   * Returns the number of payloads delivered.
   */
  async pollOnce(): Promise<number> {
    const { contractId, pageLimit } = this.options;
    if (!contractId) return 0;

    const response = await this.source.getEvents({
      startLedger: this.cursor,
      filters: [{ type: 'contract', contractIds: [contractId] }],
      limit: pageLimit,
    });

    let relayed = 0;
    for (const event of response.events) {
      relayed += await this.handleEvent(event);
    }

    const lastLedger = response.events.at(-1)?.ledger;
    const nextCursor =
      lastLedger !== undefined ? lastLedger + 1 : response.latestLedger + 1;
    this.cursor = Math.max(this.cursor, nextCursor);
    if (this.redis) await this.redis.set(CURSOR_KEY, String(this.cursor));

    return relayed;
  }

  private async handleEvent(event: rpc.Api.EventResponse): Promise<number> {
    const updatedUrl = readWebhookUpdatedUrl(event);
    if (updatedUrl !== undefined) {
      this.webhookUrl = updatedUrl;
      this.logger.log(
        this.webhookUrl
          ? `Relay webhook updated to ${this.webhookUrl}`
          : 'Relay webhook cleared',
      );
      return 0;
    }

    const payload = buildRelayPayload(event);
    if (!payload) return 0;

    if (!this.webhookUrl) {
      this.logger.warn(
        `No relay webhook configured; dropping ${payload.eventType} for session ${payload.sessionId}`,
      );
      return 0;
    }

    await this.deliver(this.webhookUrl, payload);
    return 1;
  }

  private async tick(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      await this.pollOnce();
    } catch (error) {
      this.logger.error(
        `Contract event poll failed: ${(error as Error).message}`,
      );
    } finally {
      this.polling = false;
    }
  }
}
