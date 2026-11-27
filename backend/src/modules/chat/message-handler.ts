/**
 * message-handler.ts — persists incoming Zalo messages to the database.
 * Called from zalo-pool's startListener on every 'message' / 'undo' event.
 */
import { prisma } from '../../shared/database/prisma-client.js';
import { logger } from '../../shared/utils/logger.js';
import { randomUUID } from 'node:crypto';
import { emitWebhook } from '../api/webhook-service.js';
import { pendingReplies, pendingSenders } from './chat-routes.js';
import { chatbotService, isRecentAiMessage } from '../chatbot/chatbot-service.js';
import { chatbotStateMachine } from '../chatbot/chatbot-state-machine.js';
import { findMatchingContact } from '../contacts/contact-merge-service.js';
import { mediaService } from '../media/media-service.js';

export interface IncomingMessage {
  accountId: string;
  senderUid: string;
  senderName: string;       // zaloName (from cache or dName fallback)
  content: string;
  contentType: string;      // text, image, sticker, video, voice, gif, link, file
  msgId: string;
  cliMsgId?: string;
  timestamp: number;        // epoch ms
  isSelf: boolean;
  threadId: string;         // For user: contact UID. For group: group ID
  threadType: 'user' | 'group'; // user or group conversation
  groupName?: string;       // group name if group message
  groupAvatarUrl?: string;  // group avatar url if group message
  attachments?: any[];
  quote?: any;
}

export interface HandleMessageResult {
  message: {
    id: string;
    conversationId: string;
    zaloMsgId: string | null;
    senderType: string;
    senderUid: string | null;
    senderName: string | null;
    content: string | null;
    contentType: string;
    attachments: any;
    isDeleted: boolean;
    deletedAt: Date | null;
    sentAt: Date;
    repliedByUserId: string | null;
    createdAt: Date;
  };
  conversationId: string;
  orgId: string;
  contactId: string | null;
  assignedUserId: string | null;
}

export function getMessageCliMsgId(message: any): string {
  if (Array.isArray(message.attachments)) {
    for (const att of (message.attachments as any[])) {
      if (att && typeof att === 'object' && att.cliMsgId) {
        return String(att.cliMsgId);
      }
    }
  }
  return String(new Date(message.sentAt).getTime());
}

export function getRTypeFromIcon(icon: string): number {
  if (!icon) return -1;
  const trimmed = icon.trim();
  switch (trimmed) {
    case ':>':
      return 0;
    case '/-strong':
      return 3;
    case '/-heart':
      return 5;
    case ':o':
    case ':-o':
      return 32;
    case ':-(( ':
    case ':-(':
    case ':-((':
    case ':(( ':
    case ':-((':
      return 2;
    case ':-h':
    case '>-|':
      return 20;
    case ':-*':
      return 8;
    case ":')":
      return 7;
    case '/-loveu':
      return 133;
    case '/-rose':
      return 120;
    case '/-break':
      return 65;
    case '/-weak':
      return 4;
    case ';xx':
      return 29;
    case ';-)':
      return 45;
    case '/-bd':
      return 126;
    case '/-bome':
      return 127;
    case '/-ok':
      return 68;
    case '/-thanks':
    case '_()_':
      return 70;
    case ':))':
      return 62;
    case '/-shit':
      return 66;
    case '/-beer':
      return 99;
    default:
      return 0;
  }
}

export async function handleIncomingMessage(
  msg: IncomingMessage,
): Promise<HandleMessageResult | null> {
  try {
    const account = await prisma.zaloAccount.findUnique({
      where: { id: msg.accountId },
      select: { orgId: true, ownerUserId: true, displayName: true },
    });
    if (!account) return null;

    // Check if message is a batch delete / undo sync event from Zalo
    if (typeof msg.content === 'string' && (msg.content.includes('clientDelMsgId') || msg.content.includes('globalDelMsgId'))) {
      try {
        const parsed = JSON.parse(msg.content);
        const items = Array.isArray(parsed) ? parsed : [parsed];
        const idsToDelete: string[] = [];
        for (const item of items) {
          if (item.clientDelMsgId && String(item.clientDelMsgId) !== '0') {
            idsToDelete.push(String(item.clientDelMsgId));
          }
          if (item.globalDelMsgId && String(item.globalDelMsgId) !== '0') {
            idsToDelete.push(String(item.globalDelMsgId));
          }
        }
        if (idsToDelete.length > 0) {
          const matched = await prisma.message.findMany({
            where: { zaloMsgId: { in: idsToDelete } },
            select: { id: true, senderType: true },
          });
          const selfIds = matched.filter(m => m.senderType === 'self').map(m => m.id);
          const contactIds = matched.filter(m => m.senderType !== 'self').map(m => m.id);

          if (selfIds.length > 0) {
            await prisma.message.deleteMany({
              where: { id: { in: selfIds } },
            });
          }
          if (contactIds.length > 0) {
            await prisma.message.updateMany({
              where: { id: { in: contactIds } },
              data: { isDeleted: true, deletedAt: new Date() },
            });
          }
          logger.info(`[message-handler] Processed batch delete: ${selfIds.length} self deleted from DB, ${contactIds.length} contact soft-deleted`);
        }
      } catch (e) {
        logger.warn('[message-handler] Failed to parse delete sync event:', e);
      }
      return null;
    }

    const contactData = await upsertContact(msg, account.orgId);
    if (!contactData) return null;
    
    if (contactData.contactType === 'other') {
      logger.info(`[message-handler] Ignored message for 'other' contact ${contactData.id}`);
      return null;
    }

    const contactId = contactData.id;

    const conversation = await findOrCreateConversation(msg, account.orgId, contactId);

    const sentAt = new Date(msg.timestamp);
    if (msg.msgId) {
      const existingMessage = await prisma.message.findFirst({
        where: {
          conversationId: conversation.id,
          zaloMsgId: msg.msgId,
        },
      });

      if (existingMessage) {
        logger.warn(
          `[message-handler] Duplicate Zalo message ignored: ${msg.msgId}`,
        );
        return null;
      }
    }

    if (msg.isSelf && msg.msgId) {
      // Only link to an existing message if it was created locally without a Zalo ID (zaloMsgId is null).
      // If previous messages already have a zaloMsgId, this is a distinct new message (e.g. repeated emoji or quick messages).
      const unconfirmedSelfMessage = await prisma.message.findFirst({
        where: {
          conversationId: conversation.id,
          senderType: 'self',
          zaloMsgId: null,
          content: msg.content || '',
          sentAt: {
            gte: new Date(Date.now() - 30000),
          },
        },
      });

      if (unconfirmedSelfMessage) {
        await prisma.message.update({
          where: { id: unconfirmedSelfMessage.id },
          data: { zaloMsgId: String(msg.msgId) },
        });
        logger.info(`[message-handler] Linked zaloMsgId ${msg.msgId} to unconfirmed self message: ${unconfirmedSelfMessage.id}`);
        return null;
      }
    }

    const attachments = Array.isArray(msg.attachments) ? [...msg.attachments] : [];
    if (msg.cliMsgId) {
      attachments.push({ cliMsgId: msg.cliMsgId });
    }

    let quoteData = msg.quote;
    if (typeof quoteData === 'string') {
      try {
        quoteData = JSON.parse(quoteData);
      } catch {}
    }

    if (quoteData && typeof quoteData === 'object') {
      attachments.push({ quote: quoteData });
    }

    let replyToId = pendingReplies.get(conversation.id) || null;
    if (replyToId) {
      pendingReplies.delete(conversation.id);
    } else if (quoteData && typeof quoteData === 'object') {
      const quoteGlobalId = quoteData.globalMsgId ?? quoteData.msgId ?? quoteData.gMsgID;
      const quoteCliId = quoteData.cliMsgId ?? quoteData.cMsgID ?? quoteData.cMsgId;

      const orConditions = [];
      if (quoteGlobalId && String(quoteGlobalId) !== '0') {
        orConditions.push({ zaloMsgId: String(quoteGlobalId) });
      }
      if (quoteCliId && String(quoteCliId) !== '0') {
        orConditions.push({ zaloMsgId: String(quoteCliId) });
      }

      let parentMsg = null;
      if (orConditions.length > 0) {
        parentMsg = await prisma.message.findFirst({
          where: {
            conversationId: conversation.id,
            OR: orConditions,
          },
          select: { id: true },
        });
      }

      // Fallback: match by exact content in the same conversation
      if (!parentMsg && typeof quoteData.msg === 'string' && quoteData.msg.trim()) {
        parentMsg = await prisma.message.findFirst({
          where: {
            conversationId: conversation.id,
            content: quoteData.msg.trim(),
          },
          orderBy: { sentAt: 'desc' },
          select: { id: true },
        });
      }

      if (parentMsg) {
        replyToId = parentMsg.id;
      } else if (quoteGlobalId || (typeof quoteData.msg === 'string' && quoteData.msg.trim())) {
        // Create synthetic parent message if not yet synced in DB
        try {
          const synthZaloMsgId = quoteGlobalId && String(quoteGlobalId) !== '0'
            ? String(quoteGlobalId)
            : (quoteCliId && String(quoteCliId) !== '0' ? String(quoteCliId) : null);
          const synthSentAt = quoteData.ts ? new Date(Number(quoteData.ts)) : new Date(msg.timestamp - 1000);
          const synthSenderUid = quoteData.ownerId ? String(quoteData.ownerId) : null;
          const isSynthSelf = Boolean(synthSenderUid && synthSenderUid === msg.senderUid && msg.isSelf);

          const createdParent = await prisma.message.create({
            data: {
              id: randomUUID(),
              conversationId: conversation.id,
              zaloMsgId: synthZaloMsgId,
              senderType: isSynthSelf ? 'self' : 'contact',
              senderUid: synthSenderUid,
              senderName: quoteData.fromD || (isSynthSelf ? account.displayName : 'Khách hàng'),
              content: quoteData.msg || '',
              contentType: 'text',
              sentAt: synthSentAt,
            },
            select: { id: true },
          });
          replyToId = createdParent.id;
        } catch (synthErr) {
          logger.warn('[message-handler] Failed to create synthetic quote parent message:', synthErr);
        }
      }
    }

    const pendingSender = pendingSenders.get(conversation.id);
    let repliedByUserId: string | null = null;
    let senderName = msg.senderName || null;

    if (msg.isSelf) {
      if (pendingSender && Date.now() - pendingSender.timestamp < 60000) {
        repliedByUserId = pendingSender.userId;
        if (!senderName || senderName === 'Unknown') {
          senderName = pendingSender.fullName;
        }
        pendingSenders.delete(conversation.id);
      } else if (!senderName || senderName === 'Unknown') {
        senderName = account?.displayName || null;
      }
    }

    const isAi = msg.isSelf ? isRecentAiMessage(conversation.id, msg.content || '') : false;

    const message = await prisma.message.create({
      data: {
        id: randomUUID(),
        conversationId: conversation.id,
        zaloMsgId: msg.msgId || null,
        senderType: msg.isSelf ? 'self' : 'contact',
        senderUid: msg.senderUid,
        senderName,
        content: msg.content || '',
        contentType: msg.contentType || 'text',
        attachments,
        replyToId,
        repliedByUserId,
        isAi,
        sentAt,
      },
      include: {
        replyTo: {
          select: {
            id: true,
            senderName: true,
            content: true,
            contentType: true,
            attachments: true,
            isNote: true,
          },
        },
        repliedBy: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    await updateConversationAfterMessage(conversation.id, sentAt, msg.isSelf);

    // Track first outbound contact date — set once when agent sends first message
    if (msg.isSelf && contactId) {
      prisma.contact.updateMany({
        where: { id: contactId, firstContactDate: null },
        data: { firstContactDate: new Date(msg.timestamp) },
      }).catch(() => {});
    }

    // Background local media archiving (fire-and-forget, non-blocking)
    if (
      ['image', 'file', 'video', 'voice'].includes(msg.contentType) ||
      (Array.isArray(attachments) && attachments.length > 0)
    ) {
      mediaService.downloadMessageAttachments(message.id).catch((err) => {
        logger.warn(`[chat] Background media download failed for message ${message.id}:`, err);
      });
    }

    // Emit webhook for message event (fire-and-forget)
    emitWebhook(account.orgId, msg.isSelf ? 'message.sent' : 'message.received', {
      messageId: message.id,
      conversationId: conversation.id,
      senderUid: msg.senderUid,
      content: msg.content,
      contentType: msg.contentType,
      sentAt: message.sentAt,
    });

    // AI Auto Chat Hook
    if (msg.isSelf) {
      // If staff manually sent a message from CRM or Zalo app, auto-pause AI for 60 minutes
      if (!isAi) {
        chatbotStateMachine.pauseAi(conversation.id, 'Nhân viên trực tiếp gửi tin nhắn', 60).catch(() => {});
      }
    } else if (msg.threadType === 'user' && msg.contentType !== 'call') {
      const isImage = msg.contentType === 'image' || (Array.isArray(msg.attachments) && msg.attachments.some((a: any) => a?.type === 'image' || a?.url));
      const hasContent = Boolean(msg.content && msg.content.trim().length > 0);
      if (hasContent || isImage) {
        // Inbound message or image from customer -> trigger AI Auto Chat pipeline asynchronously
        chatbotService.processIncomingMessage(
          conversation.id,
          msg.content || '',
          account.orgId,
          msg.accountId,
          contactId || undefined,
          msg.attachments,
          msg.contentType
        ).catch((e) => logger.error('[message-handler] AI auto reply pipeline error:', e));
      }
    }

    return {
      message,
      conversationId: conversation.id,
      orgId: account.orgId,
      contactId,
      assignedUserId: (conversation as any).assignedUserId ?? contactData.assignedUserId ?? null,
    };
  } catch (err) {
    logger.error('[message-handler] handleIncomingMessage error:', err);
    return null;
  }
}

// Upsert contact — handles both user and group conversations
async function upsertContact(msg: IncomingMessage, orgId: string): Promise<{ id: string; contactType: string; assignedUserId: string | null } | null> {
  // Group messages: create/update a "contact" record representing the group
  if (msg.threadType === 'group') {
    const groupUid = msg.threadId;
    if (!groupUid) return null;

    try {
      const groupContact = await prisma.contact.upsert({
        where: { orgId_zaloUid: { orgId, zaloUid: groupUid } },
        update: {
          ...(msg.groupName ? { fullName: msg.groupName } : {}),
          ...(msg.groupAvatarUrl ? { avatarUrl: msg.groupAvatarUrl } : {}),
        },
        create: {
          id: randomUUID(),
          orgId,
          zaloUid: groupUid,
          fullName: msg.groupName || 'Nhóm',
          avatarUrl: msg.groupAvatarUrl || null,
          metadata: { isGroup: true },
        },
        select: { id: true, fullName: true, contactType: true, assignedUserId: true },
      });
      return { id: groupContact.id, contactType: groupContact.contactType, assignedUserId: groupContact.assignedUserId };
    } catch {
      const existing = await prisma.contact.findFirst({
        where: { zaloUid: groupUid, orgId },
        select: { id: true, contactType: true, assignedUserId: true },
      });
      return existing ? { id: existing.id, contactType: existing.contactType, assignedUserId: existing.assignedUserId } : null;
    }
  }

  // For 1-1 user messages:
  // If isSelf = true, the target contact is threadId (the person being messaged).
  // If isSelf = false, the target contact is senderUid (the person who sent the message).
  const targetUid = msg.isSelf ? msg.threadId : msg.senderUid;
  if (!targetUid) return null;

  // 1. Check if an existing contact matches across any linked accounts or identifiers
  const matchedContact = await findMatchingContact(orgId, {
    zaloUid: targetUid,
    fullName: !msg.isSelf ? msg.senderName : null,
  });

  if (matchedContact) {
    if (!msg.isSelf && msg.senderName) {
      const isInvalid = (name?: string | null) =>
        !name || name === 'Khách hàng' || name === 'Khách hàng Zalo' || name === 'Unknown';
      const updateData: Record<string, any> = {};
      if (isInvalid(matchedContact.zaloName)) {
        updateData.zaloName = msg.senderName;
      }
      if (isInvalid(matchedContact.fullName)) {
        updateData.fullName = msg.senderName;
      }
      if (Object.keys(updateData).length > 0) {
        await prisma.contact.update({
          where: { id: matchedContact.id },
          data: updateData,
        });
      }
    }
    return {
      id: matchedContact.id,
      contactType: matchedContact.contactType || 'customer',
      assignedUserId: matchedContact.assignedUserId ?? null,
    };
  }

  try {
    const contact = await prisma.contact.upsert({
      where: { orgId_zaloUid: { orgId, zaloUid: targetUid } },
      update: {
        ...(!msg.isSelf && msg.senderName ? { zaloName: msg.senderName } : {}),
      },
      create: {
        id: randomUUID(),
        orgId,
        zaloUid: targetUid,
        zaloName: msg.isSelf ? null : (msg.senderName || null),
        fullName: msg.isSelf ? null : (msg.senderName || null),
        metadata: { linkedZaloUids: [targetUid] },
      },
      select: { id: true, fullName: true, zaloName: true, contactType: true, assignedUserId: true },
    });
    return { id: contact.id, contactType: contact.contactType, assignedUserId: contact.assignedUserId };
  } catch {
    const existing = await prisma.contact.findFirst({
      where: { zaloUid: targetUid, orgId },
      select: { id: true, contactType: true, assignedUserId: true },
    });
    return existing ? { id: existing.id, contactType: existing.contactType, assignedUserId: existing.assignedUserId } : null;
  }
}

// Deduplicate and merge any parallel conversation threads for the same threadId
export async function mergeDuplicateConversations(
  orgId: string,
  externalThreadId: string,
  primaryId: string,
): Promise<void> {
  try {
    const duplicates = await prisma.conversation.findMany({
      where: {
        orgId,
        externalThreadId,
        id: { not: primaryId },
      },
      select: { id: true },
    });

    if (duplicates.length === 0) return;

    logger.info(
      `[message-handler] Merging ${duplicates.length} duplicate conversation(s) into primary ${primaryId} for thread ${externalThreadId}`,
    );

    for (const dup of duplicates) {
      await prisma.message.updateMany({
        where: { conversationId: dup.id },
        data: { conversationId: primaryId },
      });
      await prisma.order.updateMany({
        where: { conversationId: dup.id },
        data: { conversationId: primaryId },
      }).catch(() => {});
      await prisma.notification.updateMany({
        where: { conversationId: dup.id },
        data: { conversationId: primaryId },
      }).catch(() => {});
      await prisma.aiAuditLog.updateMany({
        where: { conversationId: dup.id },
        data: { conversationId: primaryId },
      }).catch(() => {});
      await prisma.conversationAiState.deleteMany({
        where: { conversationId: dup.id },
      }).catch(() => {});
      await prisma.conversation.delete({
        where: { id: dup.id },
      }).catch((e) => {
        logger.warn(`[message-handler] Could not delete duplicate conversation ${dup.id}:`, e);
      });
    }
  } catch (err) {
    logger.warn('[message-handler] mergeDuplicateConversations error:', err);
  }
}

// Find or create conversation — externalThreadId = threadId for both user and group
async function findOrCreateConversation(
  msg: IncomingMessage,
  orgId: string,
  contactId: string | null,
) {
  const externalThreadId = msg.threadId;

  // 1. Direct match: conversation already linked to this zaloAccountId and externalThreadId
  let existing = await prisma.conversation.findFirst({
    where: { zaloAccountId: msg.accountId, externalThreadId },
    select: { id: true, contactId: true, zaloAccountId: true, contact: { select: { assignedUserId: true } } },
  });

  // 2. Auto-recognize existing conversation in org when reconnecting or re-adding account (same zaloUid only)
  if (!existing && externalThreadId) {
    const currentMsgAcc = await prisma.zaloAccount.findUnique({
      where: { id: msg.accountId },
      select: { zaloUid: true },
    });
    const existingInOrg = await prisma.conversation.findFirst({
      where: {
        orgId,
        externalThreadId,
        ...(currentMsgAcc?.zaloUid ? { zaloAccount: { zaloUid: currentMsgAcc.zaloUid } } : {}),
      },
      orderBy: { lastMessageAt: 'desc' },
      select: { id: true, contactId: true, zaloAccountId: true, contact: { select: { assignedUserId: true } } },
    });

    if (existingInOrg) {
      existing = existingInOrg;
      await prisma.conversation.update({
        where: { id: existing.id },
        data: {
          zaloAccountId: msg.accountId,
          ...(contactId && !existing.contactId ? { contactId } : {}),
        },
      }).catch((err) => {
        logger.warn(`[message-handler] Failed to re-link conversation ${existing!.id} to account ${msg.accountId}:`, err);
      });
      logger.info(`[message-handler] Auto-recognized existing customer conversation ${existing.id} (${externalThreadId}) upon reconnect to account ${msg.accountId}`);
    }
  }

  // 3. Contact match for 1-1 user chats: if externalThreadId differed, find by contactId
  if (!existing && contactId && msg.threadType === 'user') {
    const existingByContact = await prisma.conversation.findFirst({
      where: {
        orgId,
        contactId,
        threadType: 'user',
      },
      orderBy: { lastMessageAt: 'desc' },
      select: { id: true, contactId: true, zaloAccountId: true, contact: { select: { assignedUserId: true } } },
    });

    if (existingByContact) {
      existing = existingByContact;
      await prisma.conversation.update({
        where: { id: existing.id },
        data: {
          zaloAccountId: msg.accountId,
          externalThreadId,
        },
      }).catch((err) => {
        logger.warn(`[message-handler] Failed to re-link contact conversation ${existing!.id} to account ${msg.accountId}:`, err);
      });
      logger.info(`[message-handler] Auto-recognized existing customer conversation ${existing.id} (contactId ${contactId}) upon reconnect to account ${msg.accountId}`);
    }
  }

  if (existing) {
    if (contactId && existing.contactId !== contactId) {
      await prisma.conversation.update({
        where: { id: existing.id },
        data: { contactId },
      }).catch(() => {});
    }

    // Deduplicate any legacy parallel conversation rows for this thread
    if (externalThreadId) {
      mergeDuplicateConversations(orgId, externalThreadId, existing.id).catch(() => {});
    }

    return { id: existing.id, assignedUserId: existing.contact?.assignedUserId };
  }

  // 4. Truly new customer conversation
  const created = await prisma.conversation.create({
    data: {
      id: randomUUID(),
      orgId,
      zaloAccountId: msg.accountId,
      contactId,
      threadType: msg.threadType,
      externalThreadId,
      lastMessageAt: new Date(msg.timestamp),
      unreadCount: msg.isSelf ? 0 : 1,
      isReplied: msg.isSelf,
    },
    select: { id: true, contact: { select: { assignedUserId: true } } },
  });

  return { id: created.id, assignedUserId: created.contact?.assignedUserId };
}

// Update conversation metadata after a new message
async function updateConversationAfterMessage(
  conversationId: string,
  sentAt: Date,
  isSelf: boolean,
): Promise<void> {
  const updateData: any = { lastMessageAt: sentAt };
  if (isSelf) {
    updateData.isReplied = true;
    updateData.unreadCount = 0;
  } else {
    updateData.unreadCount = { increment: 1 };
    updateData.isReplied = false;
  }
  await prisma.conversation.update({ where: { id: conversationId }, data: updateData });
}

// Handle message undo (Zalo undo event): hard-delete if sent by us ('self'), soft-delete if sent by contact
export async function handleMessageUndo(accountId: string, zaloMsgId: string): Promise<{ isSelf: boolean } | null> {
  try {
    const existingMessages = await prisma.message.findMany({
      where: { zaloMsgId: String(zaloMsgId) },
    });
    if (existingMessages.length === 0) return null;

    let hasSelf = false;
    for (const msg of existingMessages) {
      if (msg.senderType === 'self') {
        hasSelf = true;
        await prisma.message.delete({ where: { id: msg.id } });
      } else {
        await prisma.message.update({
          where: { id: msg.id },
          data: { isDeleted: true, deletedAt: new Date() },
        });
      }
    }
    logger.info(`[message-handler] Undo message ${zaloMsgId} for account ${accountId} (hasSelf: ${hasSelf})`);
    return { isSelf: hasSelf };
  } catch (err) {
    logger.error('[message-handler] handleMessageUndo error:', err);
    return null;
  }
}

export interface IncomingReaction {
  accountId: string;
  msgId: string;
  cliMsgId?: string;
  threadId: string;
  isGroup: boolean;
  icon: string;
  rType: number;
  count?: number;
  senderUid: string;
  senderName?: string;
  avatarUrl?: string;
  isSelf: boolean;
}

export interface MessageReactionItem {
  icon: string;
  emoji: string;
  rType: number;
  uid: string;
  userName: string;
  avatarUrl?: string;
  isSelf: boolean;
  count: number;
  updatedAt: string;
}

export function getEmojiFromReactionIcon(icon: string): string {
  if (!icon) return '';
  const trimmed = icon.trim();
  switch (trimmed) {
    case '/-heart':
      return '❤️';
    case '/-strong':
      return '👍';
    case ':>':
      return '😆';
    case ':o':
    case ':-o':
      return '😲';
    case ':-h':
    case '>-|':
      return '😡';
    case ':-(( ':
    case ':-(':
    case ':-((':
    case ':(( ':
    case ':(( ':
    case ':-((':
      return '😭';
    case ':-*':
      return '😘';
    case ":')":
      return '😂';
    case '/-rose':
      return '🌹';
    case '/-break':
      return '💔';
    case '/-weak':
      return '👎';
    case ';xx':
      return '😍';
    case ';-)':
      return '😉';
    case '/-bd':
      return '🎂';
    case '/-bome':
      return '💣';
    case '/-ok':
      return '👌';
    case '/-thanks':
    case '_()_':
      return '🙏';
    case ':))':
      return '😁';
    case '/-loveu':
      return '🤟';
    case '/-shit':
      return '💩';
    case '/-beer':
      return '🍺';
    default:
      if (trimmed.includes('heart')) return '❤️';
      if (trimmed.includes('strong') || trimmed.includes('like')) return '👍';
      if (trimmed.includes('cry') || trimmed.includes('sad')) return '😭';
      return trimmed;
  }
}

// Handle reaction event on a message
export async function handleMessageReaction(
  reaction: IncomingReaction,
): Promise<{ messageId: string; conversationId: string; zaloMsgId: string; reactions: MessageReactionItem[] } | null> {
  try {
    if (!reaction.msgId) return null;

    // Find message by zaloMsgId in conversations linked to this Zalo account
    const message = await prisma.message.findFirst({
      where: {
        zaloMsgId: String(reaction.msgId),
        conversation: {
          zaloAccountId: reaction.accountId,
        },
      },
      select: {
        id: true,
        conversationId: true,
        zaloMsgId: true,
        reactions: true,
      },
    });

    if (!message) {
      logger.warn(`[message-handler] Reaction target message not found for msgId ${reaction.msgId}`);
      return null;
    }

    let existingReactions: MessageReactionItem[] = [];
    if (Array.isArray(message.reactions)) {
      existingReactions = (message.reactions as unknown as any[]).map((item) => ({
        ...item,
        count: typeof item.count === 'number' ? item.count : 1,
      }));
    }

    const isRemove = !reaction.icon || reaction.icon === '' || reaction.rType === -1;

    if (isRemove) {
      // Remove all reactions of this user (or self)
      if (reaction.isSelf) {
        existingReactions = existingReactions.filter((r) => !r.isSelf);
      } else {
        existingReactions = existingReactions.filter((r) => !(r.uid && r.uid === reaction.senderUid));
      }
    } else {
      const emoji = getEmojiFromReactionIcon(reaction.icon);
      const incomingCount = typeof reaction.count === 'number' && reaction.count > 0 ? reaction.count : 1;

      // Find if this user already has this specific emoji
      const existingIdx = existingReactions.findIndex((r) => {
        const isSameUser = reaction.isSelf ? r.isSelf : (r.uid && r.uid === reaction.senderUid);
        return isSameUser && (r.emoji === emoji || r.icon === reaction.icon);
      });

      if (existingIdx >= 0) {
        // Increment count for this emoji (or set if incomingCount > 1)
        if (incomingCount > 1) {
          existingReactions[existingIdx].count = incomingCount;
        } else {
          existingReactions[existingIdx].count = (existingReactions[existingIdx].count || 1) + 1;
        }
        existingReactions[existingIdx].updatedAt = new Date().toISOString();
        if (reaction.avatarUrl) existingReactions[existingIdx].avatarUrl = reaction.avatarUrl;
        if (reaction.senderName) existingReactions[existingIdx].userName = reaction.senderName;
      } else {
        // New emoji for this user: add it to their reactions, keeping existing ones!
        existingReactions.push({
          icon: reaction.icon,
          emoji,
          rType: reaction.rType,
          uid: reaction.senderUid,
          userName: reaction.senderName || (reaction.isSelf ? 'Bạn' : 'Người dùng'),
          avatarUrl: reaction.avatarUrl,
          isSelf: reaction.isSelf,
          count: incomingCount,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    await prisma.message.update({
      where: { id: message.id },
      data: {
        reactions: existingReactions as any,
      },
    });

    return {
      messageId: message.id,
      conversationId: message.conversationId,
      zaloMsgId: message.zaloMsgId || String(reaction.msgId),
      reactions: existingReactions,
    };
  } catch (err) {
    logger.error('[message-handler] handleMessageReaction error:', err);
    return null;
  }
}

