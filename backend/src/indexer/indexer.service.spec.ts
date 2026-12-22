import { nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import {
  IndexerOptions,
  IndexerService,
  SorobanEventSource,
} from './indexer.service';

function symbol(value: string): xdr.ScVal {
  return nativeToScVal(value, { type: 'symbol' });
}

function contractEvent(
  topics: xdr.ScVal[],
  value: xdr.ScVal,
): rpc.Api.EventResponse {
  return { topic: topics, value } as unknown as rpc.Api.EventResponse;
}

describe('IndexerService', () => {
  const contractId = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHTA2';
  const sessionBytes = Buffer.alloc(32, 0xcd);
  const sessionId = sessionBytes.toString('hex');
  const webhookUrl = 'https://relay.test/hook';

  const baseOptions: IndexerOptions = {
    contractId,
    startLedger: 10,
    pollIntervalMs: 0,
    pageLimit: 100,
  };

  let getEvents: jest.Mock;
  let source: SorobanEventSource;
  let deliver: jest.Mock;
  let service: IndexerService;

  function createService(
    options: Partial<IndexerOptions> = {},
  ): IndexerService {
    return new IndexerService(source, deliver, { ...baseOptions, ...options });
  }

  const completedEvent = (): rpc.Api.EventResponse =>
    contractEvent(
      [symbol('SessionCompleted'), nativeToScVal(sessionBytes)],
      nativeToScVal({ seller: 'GSELLER', completed_at: 1_700_000_000n }),
    );

  beforeEach(() => {
    getEvents = jest.fn();
    source = { getEvents };
    deliver = jest.fn().mockResolvedValue(undefined);
  });

  it('relays session events as { sessionId, eventType, data } payloads', async () => {
    getEvents.mockResolvedValue({
      latestLedger: 12,
      events: [completedEvent()],
    });
    service = createService({ webhookUrl });

    await expect(service.pollOnce()).resolves.toBe(1);

    expect(deliver).toHaveBeenCalledWith(webhookUrl, {
      sessionId,
      eventType: 'SessionCompleted',
      data: { seller: 'GSELLER', completed_at: '1700000000' },
    });
    expect(getEvents).toHaveBeenCalledWith({
      startLedger: 10,
      filters: [{ type: 'contract', contractIds: [contractId] }],
      limit: 100,
    });
  });

  it('learns the relay URL from a WebhookUpdated event before relaying', async () => {
    getEvents.mockResolvedValue({
      latestLedger: 20,
      events: [
        contractEvent(
          [symbol('WebhookUpdated')],
          nativeToScVal({
            url: webhookUrl,
            updated_by: 'GADMIN',
            timestamp: 1n,
          }),
        ),
        completedEvent(),
      ],
    });
    service = createService();

    await expect(service.pollOnce()).resolves.toBe(1);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith(
      webhookUrl,
      expect.objectContaining({ sessionId, eventType: 'SessionCompleted' }),
    );
  });

  it('drops relayed events while no webhook is configured', async () => {
    getEvents.mockResolvedValue({
      latestLedger: 15,
      events: [completedEvent()],
    });
    service = createService();

    await expect(service.pollOnce()).resolves.toBe(0);
    expect(deliver).not.toHaveBeenCalled();
  });

  it('ignores unrelated events and advances the cursor past the latest ledger', async () => {
    getEvents.mockResolvedValue({
      latestLedger: 30,
      events: [
        contractEvent(
          [symbol('Initialized')],
          nativeToScVal({ treasury: 'GT' }),
        ),
      ],
    });
    service = createService({ webhookUrl });

    await expect(service.pollOnce()).resolves.toBe(0);
    expect(deliver).not.toHaveBeenCalled();

    getEvents.mockResolvedValue({ latestLedger: 31, events: [] });
    await service.pollOnce();

    expect(getEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ startLedger: 31 }),
    );
  });

  it('is a no-op when no contract id is configured', async () => {
    service = createService({ contractId: undefined });

    await expect(service.pollOnce()).resolves.toBe(0);
    expect(getEvents).not.toHaveBeenCalled();
  });
});
