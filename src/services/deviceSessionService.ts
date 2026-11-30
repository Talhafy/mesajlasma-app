import prisma from '../db';
import { AppError } from '../errors/AppError';
import { validDeviceChallenge, type AccessTokenPayload } from './authTokens';
import { approveAccountVaultDevice, type VaultDeviceApproval } from './accountHistoryService';

export const deviceSessionRoom = (deviceId: string) => 'auth-device:' + deviceId;
export const browserSessionRoom = (sessionId: string) => 'auth-session:' + sessionId;

export const activeDeviceSession = async ({ userId, sessionId }: AccessTokenPayload) => {
  const session = await prisma.refreshSession.findFirst({
    where: { userId, sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { deviceId: true, device: { select: { revokedAt: true, approvedAt: true } } }
  });
  if (session && (!session.deviceId || (session.device?.approvedAt && !session.device.revokedAt))) return session;

  const revoked = await prisma.refreshSession.findFirst({
    where: { userId, sessionId, device: { revokedAt: { not: null } } },
    select: { id: true }
  });
  if (revoked) throw AppError.unauthorized('DEVICE_ACCESS_REVOKED', 'Bu cihazın erişimi kaldırıldı.');
  throw AppError.unauthorized();
};

export const bindDeviceSession = async (userId: string, sessionId: string, input: VaultDeviceApproval) =>
  prisma.$transaction(async (tx) => {
    const { deviceId, challenge } = input;
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    if (!validDeviceChallenge(challenge, userId, sessionId, deviceId)) {
      throw AppError.forbidden('MLS_DEVICE_APPROVAL_INVALID', 'Cihaz doğrulama isteği geçersiz veya süresi dolmuş.');
    }
    const active = await tx.refreshSession.findFirst({
      where: { userId, sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { deviceId: true }
    });
    if (!active) throw AppError.unauthorized();
    if (active.deviceId && active.deviceId !== deviceId) {
      throw AppError.forbidden('FORBIDDEN', 'Bu oturum başka bir cihaza bağlı.');
    }
    if (active.deviceId) throw AppError.conflict('CONFLICT', 'Bu oturum zaten cihaza bağlı.');
    const approved = await approveAccountVaultDevice(userId, sessionId, input, tx);
    // Binding consumes every outstanding challenge for this logical session, including after token rotation.
    const bound = await tx.refreshSession.updateMany({
      where: { userId, sessionId, deviceId: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { deviceId }
    });
    if (bound.count !== 1) throw AppError.unauthorized();
    return approved;
  });
