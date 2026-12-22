import { Module } from '@nestjs/common';
import { rpc } from '@stellar/stellar-sdk';
import {
  INDEXER_OPTIONS,
  IndexerOptions,
  IndexerService,
  RELAY_WEBHOOK_SENDER,
  SOROBAN_EVENT_SOURCE,
  SorobanEventSource,
  WebhookSender,
} from './indexer.service';
import { RelayPayload } from './relay-payload';

const DEFAULT_RPC_URL = 'https://soroban-testnet.stellar.org';
const DEFAULT_POLL_INTERVAL_MS = 5_000;
const DEFAULT_PAGE_LIMIT = 100;

function readInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

async function postWebhook(url: string, payload: RelayPayload): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(
      `Relay webhook responded with ${response.status} ${response.statusText}`,
    );
  }
}

/**
 * Wires the off-chain event indexer: the RPC event source, the webhook
 * delivery transport, and the runtime options sourced from the environment.
 */
@Module({
  providers: [
    {
      provide: INDEXER_OPTIONS,
      useFactory: (): IndexerOptions => ({
        contractId: process.env.SOROBAN_CONTRACT_ID?.trim() || undefined,
        startLedger: readInteger(process.env.INDEXER_START_LEDGER, 0),
        pollIntervalMs: readInteger(
          process.env.INDEXER_POLL_INTERVAL_MS,
          DEFAULT_POLL_INTERVAL_MS,
        ),
        pageLimit: DEFAULT_PAGE_LIMIT,
        webhookUrl: process.env.SOROBAN_RELAY_WEBHOOK_URL?.trim() || undefined,
      }),
    },
    {
      provide: SOROBAN_EVENT_SOURCE,
      useFactory: (): SorobanEventSource => {
        const url = process.env.SOROBAN_RPC_URL?.trim() || DEFAULT_RPC_URL;
        return new rpc.Server(url, { allowHttp: url.startsWith('http://') });
      },
    },
    {
      provide: RELAY_WEBHOOK_SENDER,
      useFactory: (): WebhookSender => postWebhook,
    },
    IndexerService,
  ],
  exports: [IndexerService],
})
export class IndexerModule {}
