import { rpc, scValToNative } from '@stellar/stellar-sdk';

/**
 * Contract event types the off-chain relayer forwards to the webhook. Every one
 * of them carries the session id as its second topic.
 */
export const RELAYED_EVENT_TYPES = [
  'FundsLocked',
  'SessionCompleted',
  'SessionApproved',
  'SessionRefunded',
  'AutoRefundExecuted',
  'DisputeOpened',
  'DisputeResolved',
] as const;

export type RelayedEventType = (typeof RELAYED_EVENT_TYPES)[number];

/** Control event the admin uses to point the indexer at a relay endpoint. */
export const WEBHOOK_UPDATED_EVENT = 'WebhookUpdated';

/**
 * JSON-safe representation of a relayed contract event. `sessionId` is the
 * hex-encoded session identifier taken from the event's second topic, so it
 * round-trips the `Bytes` session key used by the contract.
 */
export interface RelayPayload {
  sessionId: string;
  eventType: string;
  data: Record<string, unknown>;
}

/** Reads the event name from the first topic (Soroban emits it as a symbol). */
export function decodeEventType(event: rpc.Api.EventResponse): string | null {
  return asString(native(event.topic[0]));
}

/**
 * Converts the event value into a JSON-safe record. Large integers become
 * strings and byte arrays become hex, so the payload survives `JSON.stringify`.
 */
export function decodeEventData(
  event: rpc.Api.EventResponse,
): Record<string, unknown> {
  const value = native(event.value);
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return {};
  if (value instanceof Uint8Array) return {};
  return jsonSafe(value) as Record<string, unknown>;
}

/**
 * Builds the `{ sessionId, eventType, data }` payload relayed to the webhook,
 * or `null` when the event is not one of the relayed session events.
 */
export function buildRelayPayload(
  event: rpc.Api.EventResponse,
): RelayPayload | null {
  const eventType = decodeEventType(event);
  if (
    !eventType ||
    !(RELAYED_EVENT_TYPES as readonly string[]).includes(eventType)
  ) {
    return null;
  }
  return {
    sessionId: asString(native(event.topic[1])) ?? '',
    eventType,
    data: decodeEventData(event),
  };
}

/**
 * Returns the relay URL carried by a `WebhookUpdated` event, `null` when the
 * updated URL is empty (clearing the endpoint), or `undefined` for any other
 * event.
 */
export function readWebhookUpdatedUrl(
  event: rpc.Api.EventResponse,
): string | null | undefined {
  if (decodeEventType(event) !== WEBHOOK_UPDATED_EVENT) return undefined;
  const url = decodeEventData(event).url;
  return typeof url === 'string' && url.length > 0 ? url : null;
}

function native(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  try {
    return scValToNative(value as never) as unknown;
  } catch {
    return undefined;
  }
}

function asString(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value instanceof Uint8Array) return Buffer.from(value).toString('hex');
  return null;
}

function jsonSafe(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) return Buffer.from(value).toString('hex');
  if (Array.isArray(value)) return value.map((entry) => jsonSafe(entry));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        jsonSafe(entry),
      ]),
    );
  }
  return value;
}
