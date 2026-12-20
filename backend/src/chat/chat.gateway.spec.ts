import { ChatGateway } from './chat.gateway';

describe('ChatGateway', () => {
  let jwt: { verifyAsync: jest.Mock };
  let chat: {
    assertParticipant: jest.Mock;
    sendMessage: jest.Mock;
    markRead: jest.Mock;
  };
  let gateway: ChatGateway;

  function socket(token = 'access-token') {
    return {
      handshake: { auth: { token }, headers: {} },
      data: {} as { user?: { id: string; roles: string[] } },
      join: jest.fn(),
      leave: jest.fn(),
      emit: jest.fn(),
      disconnect: jest.fn(),
      to: jest.fn(() => ({ emit: jest.fn() })),
    };
  }

  beforeEach(() => {
    jwt = { verifyAsync: jest.fn() };
    chat = {
      assertParticipant: jest.fn().mockResolvedValue({
        id: 'session-1',
        mentorId: 'mentor-1',
        menteeId: 'mentee-1',
      }),
      sendMessage: jest.fn(),
      markRead: jest.fn().mockResolvedValue({ updated: 1 }),
    };
    gateway = new ChatGateway(jwt as never, chat as never);
    gateway.server = { to: jest.fn(() => ({ emit: jest.fn() })) } as never;
  });

  it('authenticates an access token and joins the user room', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-1', type: 'access', roles: ['mentee'] });
    const client = socket();

    await gateway.handleConnection(client as never);

    expect(client.data.user).toEqual({ id: 'user-1', roles: ['mentee'] });
    expect(client.join).toHaveBeenCalledWith('user:user-1');
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('disconnects invalid or missing tokens', async () => {
    jwt.verifyAsync.mockRejectedValue(new Error('bad token'));
    const client = socket('bad');
    await gateway.handleConnection(client as never);
    expect(client.emit).toHaveBeenCalledWith(
      'unauthorized',
      expect.objectContaining({ message: expect.any(String) }),
    );
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });

  it('joins an authorized session room', async () => {
    const client = socket();
    client.data.user = { id: 'mentee-1', roles: ['mentee'] };

    const result = await gateway.joinSession(client as never, { sessionId: 'session-1' });

    expect(chat.assertParticipant).toHaveBeenCalledWith('session-1', 'mentee-1', false);
    expect(client.join).toHaveBeenCalledWith('session:session-1');
    expect(result).toEqual({ event: 'joined_session', data: { sessionId: 'session-1' } });
  });

  it('persists and broadcasts sent messages', async () => {
    const client = socket();
    client.data.user = { id: 'mentee-1', roles: ['mentee'] };
    const message = { id: 'message-1', content: 'Hello' };
    chat.sendMessage.mockResolvedValue(message);
    const emit = jest.fn();
    gateway.server = { to: jest.fn(() => ({ emit })) } as never;

    const result = await gateway.sendMessage(client as never, {
      sessionId: 'session-1',
      content: 'Hello',
    });

    expect(chat.sendMessage).toHaveBeenCalledWith(
      'session-1',
      'mentee-1',
      'Hello',
      undefined,
      false,
    );
    expect(emit).toHaveBeenCalledWith('new_message', message);
    expect(result).toEqual({ event: 'message_sent', data: message });
  });
});
