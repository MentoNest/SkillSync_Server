import { nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import {
  buildRelayPayload,
  decodeEventData,
  decodeEventType,
  readWebhookUpdatedUrl,
} from './relay-payload';

function symbol(value: string): xdr.ScVal {
  return nativeToScVal(value, { type: 'symbol' });
}

function contractEvent(
  topics: xdr.ScVal[],
  value: xdr.ScVal,
): rpc.Api.EventResponse {
  return { topic: topics, value } as unknown as rpc.Api.EventResponse;
}

describe('contract event relay payloads', () => {
  const sessionBytes = Buffer.alloc(32, 0xab);
  const sessionId = sessionBytes.toString('hex');

  it('reads the event name from the first topic', () => {
    const event = contractEvent(
      [symbol('SessionCompleted')],
      nativeToScVal({}),
    );
    expect(decodeEventType(event)).toBe('SessionCompleted');
  });

  it('builds a payload with the session id, event type and decoded data', () => {
    const event = contractEvent(
      [symbol('SessionCompleted'), nativeToScVal(sessionBytes)],
      nativeToScVal({ seller: 'GSELLER', completed_at: 1_700_000_000n }),
    );

    expect(buildRelayPayload(event)).toEqual({
      sessionId,
      eventType: 'SessionCompleted',
      data: { seller: 'GSELLER', completed_at: '1700000000' },
    });
  });

  it('relays every session event type, decoding large integers to strings', () => {
    const event = contractEvent(
      [symbol('FundsLocked'), nativeToScVal(sessionBytes)],
      nativeToScVal({
        buyer: 'GBUYER',
        amount: 250_000_000n,
        timestamp: 1_700_000_001n,
      }),
    );

    expect(buildRelayPayload(event)?.data).toEqual({
      buyer: 'GBUYER',
      amount: '250000000',
      timestamp: '1700000001',
    });
  });

  it('ignores events that are not relayed session events', () => {
    const event = contractEvent(
      [symbol('Initialized')],
      nativeToScVal({ treasury: 'GT' }),
    );
    expect(buildRelayPayload(event)).toBeNull();
  });

  it('returns an empty data record when the value is not a map', () => {
    const event = contractEvent(
      [symbol('SessionCompleted')],
      nativeToScVal(42),
    );
    expect(decodeEventData(event)).toEqual({});
  });

  it('reads the relay URL carried by WebhookUpdated events', () => {
    const event = contractEvent(
      [symbol('WebhookUpdated')],
      nativeToScVal({
        url: 'https://relay.test/hook',
        updated_by: 'GADMIN',
        timestamp: 1n,
      }),
    );

    expect(readWebhookUpdatedUrl(event)).toBe('https://relay.test/hook');
  });

  it('treats an empty WebhookUpdated URL as clearing the endpoint', () => {
    const cleared = contractEvent(
      [symbol('WebhookUpdated')],
      nativeToScVal({ url: '', updated_by: 'GADMIN', timestamp: 1n }),
    );
    const unrelated = contractEvent(
      [symbol('SessionCompleted')],
      nativeToScVal({}),
    );

    expect(readWebhookUpdatedUrl(cleared)).toBeNull();
    expect(readWebhookUpdatedUrl(unrelated)).toBeUndefined();
  });
});
