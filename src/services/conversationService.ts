/**
 * ============================================================================
 * SOHBET VE GRUP YÖNETİM SERVİSİ (Conversation & Group Service)
 * ============================================================================
 * 
 * Bu dosya; birebir sohbetlerin ve grup konuşmalarının oluşturulması, sohbet listesi 
 * çekme (cursor pagination), sabitleme, arşivleme, sessize alma, kaybolan mesaj 
 * modu ayarları, gruba üye ekleme/çıkarma, yönetici devretme ve grup/sohbet silme 
 * işlemlerini yürüten temel iş mantığı servisidir.
 */

import { Prisma } from '@prisma/client';
import prisma from '../db';
import { AppError } from '../errors/AppError';
import { createSignedFileUrl } from './fileStorage';
import { deleteFileIfUnreferenced } from './fileCleanup';
import { requireActiveParticipant } from './conversationAccess';
import { selectAccountHistory, serializeMessage } from './messageService';
import { removeHistoryDeliveryFor, userWithAccountVault } from './accountHistoryService';
import { attachOwnedAsset } from './uploadedAssetService';

/**
 * Sohbet nesnesine imzalı avatar URL'si ekleyen yardımcı fonksiyon.
 */
const withConversationAvatarUrl = async <T extends { avatarFileKey?: string | null }>(conversation: T) => ({
  ...conversation,
  avatarUrl: conversation.avatarFileKey ? await createSignedFileUrl(conversation.avatarFileKey) : null
});

/**
 * KULLANICININ SOHBET LİSTESİNİ ÇEKME
 * Kullanıcının üye olduğu birebir ve grup sohbetlerini son mesajları, engelleme durumları,
 * okunmamış sayıları ve kişisel tercihleriyle (pin, archive, mute) birlikte döndürür.
 */
export const listConversations = async (userId: string, cursor?: string, limit: number = 20) => {
  const takeLimit = Math.min(Math.max(limit || 20, 1), 100);
  const { page, memberships, messages } = await prisma.$transaction(async (tx) => {
    // Sıralamada yalnızca kullanıcının okuyabileceği son mesajı kullan.
    const page = await tx.$queryRaw<Array<{ id: string; messageId: string | null }>>`
      WITH visible_activity AS (
        SELECT p.id, p."isPinned", latest.id AS "messageId",
               COALESCE(latest."createdAt", c."createdAt") AS activity
        FROM "Participant" p
        JOIN "Conversation" c ON c.id = p."conversationId"
        LEFT JOIN LATERAL (
          SELECT m.id, m."createdAt"
          FROM "Message" m
          WHERE m."conversationId" = p."conversationId"
            AND (p."isActive" OR p."leftAt" IS NOT NULL)
            AND (m."expiresAt" IS NULL OR m."expiresAt" > ${new Date()})
            AND (p."historyClearedAt" IS NULL OR m."createdAt" > p."historyClearedAt")
            AND NOT EXISTS (
              SELECT 1 FROM "MessageDeletion" d WHERE d."messageId" = m.id AND d."userId" = p."userId"
            )
            AND (
              (m."createdAt" >= p."joinedAt" AND (p."leftAt" IS NULL OR m."createdAt" <= p."leftAt"))
              OR EXISTS (
                SELECT 1 FROM "ParticipantHistoryPeriod" h
                WHERE h."participantId" = p.id AND m."createdAt" BETWEEN h."joinedAt" AND h."leftAt"
              )
            )
          ORDER BY m."createdAt" DESC, m.id DESC
          LIMIT 1
        ) latest ON true
        WHERE p."userId" = ${userId}
      )
      SELECT id, "messageId"
      FROM visible_activity
      ${cursor ? Prisma.sql`
        WHERE ("isPinned", activity, id) < (
          SELECT "isPinned", activity, id FROM visible_activity WHERE id = ${cursor}
        )
      ` : Prisma.empty}
      ORDER BY "isPinned" DESC, activity DESC, id DESC
      LIMIT ${takeLimit + 1}
    `;
    const displayed = page.slice(0, takeLimit);
    const memberships = await tx.participant.findMany({
      where: { id: { in: displayed.map(({ id }) => id) } },
      include: {
        conversation: {
          include: {
            participants: { include: { user: { select: { id: true, username: true, avatarFileKey: true, lastSeenAt: true } } } }
          }
        }
      }
    });
    const messages = await tx.message.findMany({
      where: { id: { in: displayed.flatMap(({ messageId }) => messageId ? [messageId] : []) } },
      include: {
        sender: { select: { username: true } },
        reads: { select: { userId: true } },
        stars: { select: { userId: true } },
        deletions: { select: { userId: true } },
        accountHistory: selectAccountHistory(userId)
      }
    });
    return { page, memberships, messages };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

  const membershipById = new Map(memberships.map((membership) => [membership.id, membership]));
  const messageById = new Map(messages.map((message) => [message.id, message]));
  const nextCursor = page.length > takeLimit ? page[takeLimit - 1].id : null;

  // Kullanıcının engellediği ve kullanıcayı engelleyen kişilerin listesi
  const myBlocked = await prisma.blockedUser.findMany({
    where: { userId },
    select: { blockedId: true }
  });
  const myBlockedSet = new Set(myBlocked.map((r) => r.blockedId));

  const blockedMe = await prisma.blockedUser.findMany({
    where: { blockedId: userId },
    select: { userId: true }
  });
  const blockedMeSet = new Set(blockedMe.map((r) => r.userId));

  const items = await Promise.all(
    page.slice(0, takeLimit).map(async ({ id, messageId }) => {
      const membership = membershipById.get(id)!;
      const { conversation } = membership;
      const otherParticipant = conversation.isGroup
        ? null
        : conversation.participants.find((p) => p.userId !== userId);

      const otherUser = otherParticipant?.user
        ? {
          ...otherParticipant.user,
          avatarUrl: otherParticipant.user.avatarFileKey
            ? await createSignedFileUrl(otherParticipant.user.avatarFileKey)
            : null,
          isBlocked: myBlockedSet.has(otherParticipant.user.id),
          blockedByOther: blockedMeSet.has(otherParticipant.user.id)
        }
        : null;

      const lastMessageRaw = messageId ? messageById.get(messageId) : undefined;
      const lastMessage = lastMessageRaw
        ? await serializeMessage(lastMessageRaw, [], userId)
        : null;

      return {
        id: conversation.id,
        isGroup: conversation.isGroup,
        name: conversation.name,
        adminId: conversation.adminId,
        avatarFileKey: conversation.avatarFileKey,
        avatarUrl: conversation.avatarFileKey ? await createSignedFileUrl(conversation.avatarFileKey) : null,
        createdAt: conversation.createdAt,
        isPinned: membership.isPinned,
        isArchived: membership.isArchived,
        isMuted: membership.isMuted,
        isActive: membership.isActive,
        leftAt: membership.leftAt ? membership.leftAt.toISOString() : null,
        historyClearedAt: membership.historyClearedAt?.toISOString() ?? null,
        disappearingDurationSeconds: conversation.disappearingDurationSeconds,
        mlsCurrentEpoch: conversation.mlsCurrentEpoch ?? 0,
        mlsGroupId: conversation.mlsGroupId ?? null,
        isDeleted: conversation.isDeleted,
        otherUser,
        lastMessage
      };
    })
  );

  return { items, nextCursor };
};

/**
 * Sohbeti sabitler veya sabitlemeyi kaldırır.
 */
export const pinConversation = async (conversationId: string, userId: string) => {
  const participant = await requireActiveParticipant(
    conversationId,
    userId,
    'Bu sohbeti sabitleme yetkiniz yok.'
  );

  const updated = await prisma.participant.update({
    where: { id: participant.id },
    data: { isPinned: !participant.isPinned }
  });

  return { conversationId, isPinned: updated.isPinned };
};

/**
 * Sohbeti arşivler veya arşivden kaldırır.
 */
export const archiveConversation = async (conversationId: string, userId: string) => {
  const participant = await requireActiveParticipant(
    conversationId,
    userId,
    'Bu sohbeti arşivleme yetkiniz yok.'
  );

  const updated = await prisma.participant.update({
    where: { id: participant.id },
    data: { isArchived: !participant.isArchived }
  });

  return { conversationId, isArchived: updated.isArchived };
};

/**
 * Sohbeti sessize alır veya sessizden çıkarır.
 */
export const muteConversation = async (conversationId: string, userId: string) => {
  const participant = await requireActiveParticipant(
    conversationId,
    userId,
    'Bu sohbeti sessize alma yetkiniz yok.'
  );

  const updated = await prisma.participant.update({
    where: { id: participant.id },
    data: { isMuted: !participant.isMuted }
  });

  return { conversationId, isMuted: updated.isMuted };
};

/**
 * Kaybolan mesaj modunu günceller.
 */
export const updateDisappearingMode = async (conversationId: string, userId: string, durationSeconds: number | null, io: any) => {
  await requireActiveParticipant(
    conversationId,
    userId,
    'Bu sohbetin kaybolan mesaj modunu değiştirme yetkiniz yok.'
  );

  const updated = await prisma.conversation.update({
    where: { id: conversationId },
    data: { disappearingDurationSeconds: durationSeconds && durationSeconds > 0 ? durationSeconds : null },
    select: { disappearingDurationSeconds: true, participants: { where: { isActive: true }, select: { userId: true } } }
  });

  if (io) {
    io.to(updated.participants.map((member) => member.userId)).emit('sohbet_ayarlari_guncellendi', {
      conversationId,
      disappearingDurationSeconds: updated.disappearingDurationSeconds
    });
  }

  return { conversationId, disappearingDurationSeconds: updated.disappearingDurationSeconds };
};

/**
 * Birebir sohbet odası bulur veya oluşturur.
 */
export const createDirectConversation = async (currentUserId: string, targetUserId: string) => {
  if (currentUserId === targetUserId) {
    throw AppError.badRequest('CANNOT_CHAT_SELF', 'Kendinizle sohbet oluşturamazsınız.');
  }

  let conversation = await prisma.conversation.findFirst({
    where: {
      isGroup: false,
      isDeleted: false,
      AND: [
        { participants: { some: { userId: currentUserId, isActive: true } } },
        { participants: { some: { userId: targetUserId, isActive: true } } }
      ]
    }
  });

  if (!conversation) {
    conversation = await prisma.$transaction(async (tx) => {
      const readyUserCount = await tx.user.count({
        where: { id: { in: [currentUserId, targetUserId] }, ...userWithAccountVault }
      });
      if (readyUserCount !== 2) throw AppError.notFound('USER_NOT_FOUND', 'Hedef kullanıcı bulunamadı.');

      const createdConversation = await tx.conversation.create({
        data: { isGroup: false }
      });
      await tx.participant.createMany({
        data: [
          { userId: currentUserId, conversationId: createdConversation.id },
          { userId: targetUserId, conversationId: createdConversation.id }
        ],
        skipDuplicates: true
      });
      return createdConversation;
    });
  }

  const currentParticipant = await prisma.participant.findUnique({
    where: { userId_conversationId: { userId: currentUserId, conversationId: conversation.id } }
  });

  return {
    ...conversation,
    isPinned: currentParticipant?.isPinned || false,
    isArchived: currentParticipant?.isArchived || false,
    isMuted: currentParticipant?.isMuted || false
  };
};

/**
 * Grup sohbeti oluşturur.
 */
export const createGroupConversation = async (adminId: string, name: string, participantIds: string[], io: any) => {
  const allMemberIds = [...new Set([...participantIds, adminId])];

  const newGroup = await prisma.$transaction(async (tx) => {
    const readyUserCount = await tx.user.count({ where: { id: { in: allMemberIds }, ...userWithAccountVault } });
    if (readyUserCount !== allMemberIds.length) {
      throw AppError.notFound('USER_NOT_FOUND', 'Seçilen kullanıcılardan biri bulunamadı.');
    }

    const createdGroup = await tx.conversation.create({
      data: {
        isGroup: true,
        name: name.trim(),
        adminId
      }
    });
    await tx.participant.createMany({
      data: allMemberIds.map((id) => ({ userId: id, conversationId: createdGroup.id })),
      skipDuplicates: true
    });
    return createdGroup;
  });

  const responseGroup = await withConversationAvatarUrl(newGroup);
  const resultGroup = {
    ...responseGroup,
    isPinned: false,
    isArchived: false,
    isMuted: false
  };

  if (io) {
    allMemberIds.filter((id) => id !== adminId).forEach((userId) => {
      io.to(userId).emit('grup_olusturuldu', resultGroup);
    });
  }

  return resultGroup;
};

/**
 * Kullanıcının katıldığı grupları listeler.
 */
export const listGroupConversations = async (userId: string) => {
  const myGroups = await prisma.participant.findMany({
    where: {
      userId,
      isActive: true,
      conversation: {
        isGroup: true,
        isDeleted: false
      }
    },
    include: { conversation: true }
  });

  return Promise.all(
    myGroups.map(async (p: any) => {
      const responseGroup = await withConversationAvatarUrl(p.conversation);
      return {
        ...responseGroup,
        isPinned: p.isPinned,
        isArchived: p.isArchived,
        isMuted: p.isMuted,
        isActive: p.isActive,
        leftAt: p.leftAt ? p.leftAt.toISOString() : null
      };
    })
  );
};

/**
 * Grubun katılımcı listesini ve engelleme durumlarını döner.
 */
export const listGroupParticipants = async (groupId: string, userId: string) => {
  await requireActiveParticipant(
    groupId,
    userId,
    'Bu grubun üyelerini görüntüleme yetkiniz yok.'
  );

  const participants = await prisma.participant.findMany({
    where: { conversationId: groupId },
    include: { user: { select: { id: true, username: true, avatarFileKey: true, lastSeenAt: true } } }
  });

  const blockedRows = await prisma.blockedUser.findMany({
    where: { userId },
    select: { blockedId: true }
  });
  const blockedIds = new Set(blockedRows.map((r) => r.blockedId));

  const systemMessages = await prisma.message.findMany({
    where: {
      conversationId: groupId,
      content: {
        startsWith: '[SYSTEM_'
      }
    },
    select: {
      content: true
    },
    orderBy: {
      createdAt: 'desc'
    }
  });

  return Promise.all(
    participants.map(async (p: any) => {
      let leftReason: string | null = null;
      if (!p.isActive) {
        const matchingMsg = systemMessages.find(msg => {
          if (msg.content.startsWith(`[SYSTEM_LEAVE]:${p.user.username}`)) return true;
          if (msg.content.startsWith('[SYSTEM_KICK]:')) {
            const parts = msg.content.split(':');
            return parts[2] === p.user.username;
          }
          return false;
        });
        leftReason = (matchingMsg && matchingMsg.content.startsWith('[SYSTEM_KICK]:')) ? 'KICK' : 'LEAVE';
      }

      return {
        id: p.user.id,
        username: p.user.username,
        lastSeenAt: p.user.lastSeenAt,
        avatarUrl: p.user.avatarFileKey ? await createSignedFileUrl(p.user.avatarFileKey) : null,
        isBlocked: blockedIds.has(p.user.id),
        isActive: p.isActive,
        leftAt: p.leftAt ? p.leftAt.toISOString() : null,
        leftReason,
        joinedAt: p.joinedAt ? p.joinedAt.toISOString() : null
      };
    })
  );
};

/**
 * Grup adını günceller.
 */
export const updateGroupName = async (groupId: string, userId: string, newName: string) => {
  await requireActiveParticipant(
    groupId,
    userId,
    'Grup adını değiştirmek için aktif üye olmalısınız.'
  );
  const group = await prisma.conversation.findUnique({ where: { id: groupId } });
  if (!group) throw AppError.notFound('CONVERSATION_NOT_FOUND', 'Grup bulunamadı.');
  if (!group.isGroup || group.adminId !== userId) {
    throw AppError.forbidden('CONVERSATION_FORBIDDEN', 'Grup adını yalnızca yönetici değiştirebilir.');
  }

  return prisma.conversation.update({
    where: { id: groupId },
    data: { name: newName.trim() }
  });
};

/**
 * Grup resmini (avatar) günceller ve eskisini siler.
 */
export const updateGroupAvatar = async (groupId: string, userId: string, fileKey: string | null, io: any) => {
  await requireActiveParticipant(
    groupId,
    userId,
    'Grup resmini değiştirmek için aktif üye olmalısınız.'
  );
  const group = await prisma.conversation.findUnique({ where: { id: groupId } });
  if (!group) throw AppError.notFound('CONVERSATION_NOT_FOUND', 'Grup bulunamadı.');
  if (!group.isGroup || group.adminId !== userId) {
    throw AppError.forbidden('CONVERSATION_FORBIDDEN', 'Grup resmini yalnızca yönetici değiştirebilir.');
  }

  const updatedGroup = await prisma.$transaction(async (tx) => {
    if (fileKey) await attachOwnedAsset(fileKey, userId, tx);
    return tx.conversation.update({
      where: { id: groupId },
      data: { avatarFileKey: fileKey }
    });
  });

  if (group.avatarFileKey && group.avatarFileKey !== fileKey) {
    await deleteFileIfUnreferenced(group.avatarFileKey);
  }

  const responseGroup = await withConversationAvatarUrl(updatedGroup);

  if (io) {
    io.to(groupId).emit('grup_guncellendi', responseGroup);
  }

  const participant = await prisma.participant.findUnique({
    where: { userId_conversationId: { userId, conversationId: groupId } }
  });

  return {
    ...responseGroup,
    isPinned: participant?.isPinned || false,
    isArchived: participant?.isArchived || false,
    isMuted: participant?.isMuted || false
  };
};

/**
 * Gruptan üye çıkarır, kendi çıkmak isteyen üyeyi gruptan çıkarır veya grubu komple temizler.
 */
export const removeGroupParticipant = async (groupId: string, participantId: string, adminId: string, io: any) => {
  await requireActiveParticipant(
    groupId,
    adminId,
    'Bu grupta üye çıkarma veya ayrılma yetkiniz yok.'
  );
  const group = await prisma.conversation.findUnique({ where: { id: groupId } });
  if (!group) throw AppError.notFound('CONVERSATION_NOT_FOUND', 'Grup bulunamadı.');

  if (group.adminId !== adminId && participantId !== adminId) {
    throw AppError.forbidden('CONVERSATION_FORBIDDEN', 'Sadece grup yöneticisi kişi çıkarabilir!');
  }

  const adminUser = await prisma.user.findUnique({ where: { id: adminId } });
  const participantUser = await prisma.user.findUnique({ where: { id: participantId } });
  if (!adminUser || !participantUser) throw AppError.notFound('USER_NOT_FOUND', 'Kullanıcı bulunamadı.');
  await requireActiveParticipant(
    groupId,
    participantId,
    'Çıkarılacak kullanıcı grubun aktif bir üyesi değil.'
  );

  const isSelf = participantId === adminId;
  const systemContent = isSelf 
    ? `[SYSTEM_LEAVE]:${participantUser.username}`
    : `[SYSTEM_KICK]:${adminUser.username}:${participantUser.username}`;

  const leftAt = new Date();
  await (prisma.participant.update as any)({
    where: { userId_conversationId: { userId: participantId, conversationId: groupId } },
    data: { isActive: false, leftAt }
  });
  
  const systemMessage = await prisma.message.create({
    data: {
      content: systemContent,
      messageType: 'system',
      senderId: adminId,
      conversationId: groupId,
    },
    include: {
      sender: { select: { username: true } },
      reads: true,
      stars: true,
      deletions: true
    }
  });

  if (io && systemMessage) {
    const serialized = await serializeMessage(systemMessage);
    io.to([groupId, participantId]).emit('gruptan_atildi', {
      groupId, removedUserId: participantId, removedById: adminId, leftAt: leftAt.toISOString()
    });
    io.in(participantId).socketsLeave(groupId);
    io.to(groupId).except(participantId).emit('yeni_mesaj_geldi', serialized);
  }

  const remainingParticipants = await prisma.participant.findMany({
    where: { conversationId: groupId, isActive: true } as any
  });

  if (remainingParticipants.length === 0) {
    await prisma.conversation.update({
      where: { id: groupId },
      data: { adminId: null }
    });
  } else if (group.adminId === participantId) {
    let newAdminId: string | null = null;
    const historyList = group.adminHistory ? group.adminHistory.split(',') : [];
    const remainingIds = new Set(remainingParticipants.map(p => p.userId));

    for (let i = historyList.length - 1; i >= 0; i--) {
      const historicalId = historyList[i];
      if (remainingIds.has(historicalId)) {
        newAdminId = historicalId;
        break;
      }
    }

    if (!newAdminId) {
      const sorted = [...remainingParticipants].sort((a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime());
      newAdminId = sorted[0].userId;
    }

    const updatedHistory = historyList.filter(id => id !== participantId && id !== newAdminId).join(',');

    await prisma.conversation.update({
      where: { id: groupId },
      data: {
        adminId: newAdminId,
        adminHistory: updatedHistory
      }
    });

    const newAdminUser = newAdminId ? await prisma.user.findUnique({ where: { id: newAdminId } }) : null;
    if (newAdminUser) {
      const systemAdminChangeContent = `[SYSTEM_ADMIN_ASSIGN]:${newAdminUser.username}`;
      const changeMsg = await prisma.message.create({
        data: {
          content: systemAdminChangeContent,
          messageType: 'system',
          senderId: newAdminId!,
          conversationId: groupId,
        },
        include: {
          sender: { select: { username: true } },
          reads: true,
          stars: true,
          deletions: true
        }
      });
      if (io) {
        const serialized = await serializeMessage(changeMsg);
        io.to(groupId).emit('yeni_mesaj_geldi', serialized);
      }
    }

    if (io) {
      io.to(groupId).emit('grup_yonetici_degisti', { groupId, newAdminId });
    }
  }

  return { message: "İşlem başarılı.", leftAt: leftAt.toISOString() };
};

/**
 * Gruba yeni üyeler ekler.
 */
export const addGroupParticipants = async (groupId: string, participantIds: string[], adminId: string, io: any) => {
  await requireActiveParticipant(
    groupId,
    adminId,
    'Bu gruba üye ekleme yetkiniz yok.'
  );
  const uniqueUserIds = [...new Set(participantIds)];
  const readyUserCount = await prisma.user.count({ where: { id: { in: uniqueUserIds }, ...userWithAccountVault } });
  if (readyUserCount !== uniqueUserIds.length) {
    throw AppError.notFound('USER_NOT_FOUND', 'Eklenecek kullanıcılardan biri bulunamadı.');
  }

  const group = await prisma.conversation.findUnique({ where: { id: groupId } });
  if (!group) throw AppError.notFound('CONVERSATION_NOT_FOUND', 'Grup bulunamadı.');
  if (group.adminId !== adminId) {
    throw AppError.forbidden('CONVERSATION_FORBIDDEN', 'Sadece yönetici kişi ekleyabilir.');
  }

  for (const userId of uniqueUserIds) {
    const existing = await prisma.participant.findUnique({
      where: { userId_conversationId: { userId, conversationId: groupId } }
    });
    if (existing) {
      if (existing.isActive) continue;
      await prisma.$transaction(async (tx) => {
        const updated = await tx.participant.updateMany({
          where: { id: existing.id, isActive: false, joinedAt: existing.joinedAt, leftAt: existing.leftAt },
          data: { isActive: true, leftAt: null, joinedAt: new Date() }
        });
        if (updated.count && existing.leftAt) {
          await tx.participantHistoryPeriod.create({ data: {
            participantId: existing.id,
            joinedAt: existing.joinedAt,
            leftAt: existing.leftAt
          } });
        }
      });
    } else {
      await (prisma.participant.create as any)({
        data: { userId, conversationId: groupId, isActive: true, leftAt: null }
      });
    }
  }

  const newParticipants = await prisma.participant.findMany({
    where: { conversationId: groupId, userId: { in: uniqueUserIds } },
    include: { user: { select: { id: true, username: true, avatarFileKey: true, lastSeenAt: true } } }
  });

  const blockedRows = await prisma.blockedUser.findMany({
    where: { userId: adminId },
    select: { blockedId: true }
  });
  const blockedIds = new Set(blockedRows.map((r) => r.blockedId));

  const serializedMembers = await Promise.all(
    newParticipants.map(async (p: any) => ({
      id: p.user.id,
      username: p.user.username,
      lastSeenAt: p.user.lastSeenAt,
      avatarUrl: p.user.avatarFileKey ? await createSignedFileUrl(p.user.avatarFileKey) : null,
      isBlocked: blockedIds.has(p.user.id),
      isActive: p.isActive,
      leftAt: p.leftAt ? p.leftAt.toISOString() : null,
      leftReason: null,
      joinedAt: p.joinedAt ? p.joinedAt.toISOString() : null
    }))
  );

  const enrichedGroup = await withConversationAvatarUrl(group);
  const resultGroup = {
    ...enrichedGroup,
    isPinned: false,
    isArchived: false,
    isMuted: false,
    isActive: true,
    leftAt: null
  };

  const adminUser = await prisma.user.findUnique({ where: { id: adminId } });
  if (!adminUser) throw AppError.notFound('USER_NOT_FOUND', 'Yönetici bulunamadı.');

  const systemMessages: any[] = [];
  for (const participant of newParticipants) {
    const systemContent = `[SYSTEM_ADD]:${adminUser.username}:${participant.user.username}`;
    const msg = await prisma.message.create({
      data: {
        content: systemContent,
        messageType: 'system',
        senderId: adminId,
        conversationId: groupId,
      },
      include: {
        sender: { select: { username: true } },
        reads: true,
        stars: true,
        deletions: true
      }
    });
    systemMessages.push(msg);
  }

  if (io) {
    for (const msg of systemMessages) {
      const serialized = await serializeMessage(msg);
      io.to(groupId).emit('yeni_mesaj_geldi', serialized);
    }

    uniqueUserIds.forEach((userId) => {
      io.to(userId).emit('grup_olusturuldu', resultGroup);
      io.in(userId).socketsJoin(groupId);
    });

    io.to(groupId).emit('grup_uyeleri_eklendi', { groupId, newMembers: serializedMembers });
  }

  return { message: "Kişiler eklendi." };
};

/**
 * Grup yöneticiliğini (adminlik) devreder.
 */
export const transferGroupAdmin = async (groupId: string, newAdminId: string, adminId: string, io: any) => {
  await requireActiveParticipant(
    groupId,
    adminId,
    'Yöneticiliği devretmek için aktif üye olmalısınız.'
  );
  const group = await prisma.conversation.findUnique({ where: { id: groupId } });
  if (!group) throw AppError.notFound('CONVERSATION_NOT_FOUND', 'Grup bulunamadı.');
  if (group.adminId !== adminId) {
    throw AppError.forbidden('CONVERSATION_FORBIDDEN', 'Sadece kurucu yetki devredebilir.');
  }
  await requireActiveParticipant(
    groupId,
    newAdminId,
    'Yeni yönetici grubun aktif bir üyesi olmalıdır.'
  );

  const historyList = group.adminHistory ? group.adminHistory.split(',').filter(id => id !== adminId) : [];
  historyList.push(adminId);
  const newHistory = historyList.join(',');

  await prisma.conversation.update({
    where: { id: groupId },
    data: {
      adminId: newAdminId,
      adminHistory: newHistory
    }
  });

  const adminUser = await prisma.user.findUnique({ where: { id: adminId } });
  const newAdminUser = await prisma.user.findUnique({ where: { id: newAdminId } });
  if (adminUser && newAdminUser) {
    const systemContent = `[SYSTEM_ADMIN_TRANSFER]:${adminUser.username}:${newAdminUser.username}`;
    const changeMsg = await prisma.message.create({
      data: {
        content: systemContent,
        messageType: 'system',
        senderId: adminId,
        conversationId: groupId,
      },
      include: {
        sender: { select: { username: true } },
        reads: true,
        stars: true,
        deletions: true
      }
    });
    if (io) {
      const serialized = await serializeMessage(changeMsg);
      io.to(groupId).emit('yeni_mesaj_geldi', serialized);
    }
  }

  if (io) {
    io.to(groupId).emit('grup_yonetici_degisti', { groupId, newAdminId });
  }

  return { message: "Yönetici değiştirildi." };
};

/**
 * Grubu ve onunla ilişkili tüm mesaj, dosya ve verileri siler (Yalnızca Admin).
 */
export const deleteGroup = async (groupId: string, adminId: string, io: any) => {
  await requireActiveParticipant(
    groupId,
    adminId,
    'Grubu silmek için aktif üye olmalısınız.'
  );
  const result = await prisma.$transaction(async (tx) => {
    const group = await tx.conversation.findUnique({ where: { id: groupId } });
    if (!group?.isGroup || group.adminId !== adminId) return null;


    await tx.conversation.update({
      where: { id: groupId },
      data: { isDeleted: true, adminId: null }
    });

    return true;
  });

  if (!result) {
    throw AppError.forbidden('CONVERSATION_FORBIDDEN', 'Grubu yalnızca yönetici silebilir.');
  }

  if (io) {
    io.to(groupId).emit('grup_silindi', { groupId });
  }

  return { message: "Grup başarıyla silindi." };
};

/**
 * Kullanıcı için sohbet geçmişini temizler/siler.
 */
export const listPersonalHistoryCutoffs = async (userId: string) => {
  const records = await prisma.participant.findMany({
    where: { userId, historyClearedAt: { not: null } },
    select: { conversationId: true, historyClearedAt: true }
  });
  return records.map(({ conversationId, historyClearedAt }) => ({ conversationId, clearedAt: historyClearedAt!.toISOString() }));
};

export const clearPersonalConversationHistory = async (conversationId: string, userId: string, io?: import('socket.io').Server) => {
  const clearedAt = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Participant" WHERE "conversationId" = ${conversationId} AND "userId" = ${userId} FOR UPDATE`;
    const participant = await tx.participant.findUnique({
      where: { userId_conversationId: { userId, conversationId } }
    });
    if (!participant) throw AppError.notFound('CONVERSATION_NOT_FOUND', 'Sohbet bulunamadı.');
    const latest = await tx.message.findFirst({ where: { conversationId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    const through = new Date(Math.max(latest?.createdAt.getTime() ?? 0, participant.historyClearedAt?.getTime() ?? 0));
    await tx.$executeRaw`
      INSERT INTO "MessageDeletion" ("messageId", "userId")
      SELECT id, ${userId} FROM "Message" WHERE "conversationId" = ${conversationId} AND "createdAt" <= ${through}
      ON CONFLICT ("messageId", "userId") DO NOTHING
    `;
    await tx.accountHistoryMessage.deleteMany({ where: { userId, message: { conversationId, createdAt: { lte: through } } } });
    await removeHistoryDeliveryFor(tx, userId, { conversationId, through });
    await tx.participant.update({ where: { id: participant.id }, data: { historyClearedAt: through } });
    return through;
  });
  const result = { conversationId, clearedAt: clearedAt.toISOString() };
  io?.to(userId).emit('sohbet_gecmisi_temizlendi', result);
  return result;
};

export const deleteConversationHistory = async (conversationId: string, userId: string, io: any = null) => {
  const group = await prisma.conversation.findUnique({ where: { id: conversationId } });
  
  if (group && group.isGroup && group.adminId === userId) {
    const remainingParticipants = await prisma.participant.findMany({
      where: { conversationId, userId: { not: userId }, isActive: true }
    });

    let newAdminId: string | null = null;
    if (remainingParticipants.length > 0) {
      const historyList = group.adminHistory ? group.adminHistory.split(',') : [];
      const remainingIds = new Set(remainingParticipants.map(p => p.userId));

      for (let i = historyList.length - 1; i >= 0; i--) {
        const historicalId = historyList[i];
        if (remainingIds.has(historicalId)) {
          newAdminId = historicalId;
          break;
        }
      }

      if (!newAdminId) {
        const sorted = [...remainingParticipants].sort((a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime());
        newAdminId = sorted[0].userId;
      }
    }

    const updatedHistory = group.adminHistory 
      ? group.adminHistory.split(',').filter(id => id !== userId && id !== newAdminId).join(',') 
      : "";

    await prisma.conversation.update({
      where: { id: conversationId },
      data: {
        adminId: newAdminId,
        adminHistory: updatedHistory
      }
    });

    if (io && newAdminId) {
      io.to(conversationId).emit('grup_yonetici_degisti', { groupId: conversationId, newAdminId });
    }
  }

  await prisma.$transaction(async (tx) => {
    const deleted = await tx.participant.deleteMany({ where: { userId, conversationId } });
    if (deleted.count) {
      await tx.accountHistoryMessage.deleteMany({ where: { userId, message: { conversationId } } });
      await removeHistoryDeliveryFor(tx, userId, { conversationId });
      await tx.conversation.deleteMany({ where: { id: conversationId, participants: { none: {} } } });
    }
  });

  if (io) {
    io.in(userId).socketsLeave(conversationId);
    io.to(userId).emit('sohbet_gecmisi_silindi', { conversationId });
  }

  return { message: "Sohbet başarıyla temizlendi." };
};
