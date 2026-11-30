import express, { type NextFunction, type Response } from 'express';
import type { Server, Socket } from 'socket.io';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import type { CustomRequest } from '../../src/middleware/authMiddleware';
import calls from '../../src/routes/calls';
import { registerCallSocketHandlers } from '../../src/socket/handlers/callHandlers';

const { participant, conversation, findBlock, issueToken } = vi.hoisted(() => ({
  participant: { findUnique: vi.fn(), findMany: vi.fn() },
  conversation: { findFirst: vi.fn() },
  findBlock: vi.fn(),
  issueToken: vi.fn()
}));
vi.mock('../../src/db', () => ({ default: { participant, conversation, blockedUser: { findFirst: findBlock } } }));
vi.mock('../../src/services/livekit', () => ({ isLivekitConfigured: () => true, createConversationCallToken: issueToken }));
vi.mock('../../src/middleware/authMiddleware', () => ({
  authenticateToken: (req: CustomRequest, _res: Response, next: NextFunction) => {
    req.user = { userId: 'caller', username: 'caller', sessionId: 'session', tokenType: 'access', exp: 2_000_000_000 };
    next();
  }
}));

it.each([
  { isGroup: false, blocker: 'caller', allowed: false },
  { isGroup: false, blocker: 'peer', allowed: false },
  { isGroup: false, blocker: null, allowed: true },
  { isGroup: true, blocker: 'peer', allowed: true }
])('applies the call policy to tokens and invites ($isGroup, $blocker)', async ({ isGroup, blocker, allowed }) => {
  vi.clearAllMocks();
  const call = { conversationId: '21292593-4cad-4778-9e5c-83eafb4aafe2',
    callId: 'ae593e93-e1f1-48e6-b01b-bdcb7c1c1281', callType: 'audio' };
  const participants = [{ userId: 'caller' }, { userId: 'peer' }];
  const chat = { id: call.conversationId, isGroup, isDeleted: false, mlsCurrentEpoch: 1, participants };
  participant.findUnique.mockResolvedValue({ user: { id: 'caller' }, isActive: true, conversation: chat });
  participant.findMany.mockResolvedValue(participants);
  conversation.findFirst.mockResolvedValue(chat);
  const blockedId = blocker === 'caller' ? 'peer' : 'caller';
  findBlock.mockImplementation(({ where }) => where.OR.find((row: { userId: string; blockedId: string }) =>
    row.userId === blocker && row.blockedId === blockedId) ?? null);
  issueToken.mockResolvedValue({ token: 'test-token' });

  const app = express().use(express.json()).use(calls);
  await request(app).post('/calls/token').send(call).expect(allowed ? 200 : 403);
  expect(issueToken).toHaveBeenCalledTimes(allowed ? 1 : 0);

  const on = vi.fn();
  const emit = vi.fn();
  const io = { to: () => ({ emit }) };
  const user = { userId: 'caller', username: 'caller', accessTokenExpiresAt: 0 };
  registerCallSocketHandlers(io as unknown as Server, { on } as unknown as Socket, user, vi.fn());
  const invite = on.mock.calls.find(([event]) => event === 'call:invite')![1];
  const ack = vi.fn();
  await invite({ ...call, mlsEpoch: 1 }, ack);
  expect(ack).toHaveBeenCalledWith(expect.objectContaining({ ok: allowed }));
  expect(emit).toHaveBeenCalledTimes(allowed ? 1 : 0);
});
