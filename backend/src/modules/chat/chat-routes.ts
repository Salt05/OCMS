/**
 * chat-routes.ts — REST API for conversations and messages.
 * All routes require JWT auth and are scoped to the user's org.
 */
import {
  FastifyInstance,
  FastifyRequest,
  FastifyReply,
} from 'fastify';

import { prisma } from '../../shared/database/prisma-client.js';
import { authMiddleware } from '../auth/auth-middleware.js';
import { requireZaloAccess } from '../zalo/zalo-access-middleware.js';
import { zaloPool } from '../zalo/zalo-pool.js';
import { zaloRateLimiter } from '../zalo/zalo-rate-limiter.js';
import { syncConversationMessages } from '../zalo/zalo-message-recovery.js';
import { handleMessageReaction, getMessageCliMsgId, getRTypeFromIcon } from './message-handler.js';
import { logger } from '../../shared/utils/logger.js';
import { config } from '../../config/index.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import { mediaService, resolveStandardMimeType, parseContentDispositionFilename } from '../media/media-service.js';

export const pendingReplies = new Map<string, string>(); // conversationId -> replyToId
export const pendingSenders = new Map<string, { userId: string; fullName: string; timestamp: number }>(); // conversationId -> sender info

type QueryParams = Record<string, string>;

export async function checkConversationContactAccess(conversationId: string, user: { id: string; role: string; orgId: string }): Promise<boolean> {
  if (['owner', 'admin'].includes(user.role)) return true;
  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, orgId: user.orgId },
    select: { contact: { select: { assignedUserId: true } } },
  });
  if (!conv || !conv.contact) return false;
  return conv.contact.assignedUserId === user.id;
}

export async function getOrResolveActiveZaloInstance(
  conversation: { id: string; zaloAccountId: string; orgId: string },
  userOrgId: string,
): Promise<{ instance: any; accountId: string } | null> {
  // Auto-heal check: if conversation has outgoing messages, verify if the sender actually matches conv.zaloAccountId
  try {
    const lastSelfMsg = await prisma.message.findFirst({
      where: { conversationId: conversation.id, senderType: 'self' },
      orderBy: { sentAt: 'desc' },
      select: { senderUid: true },
    });
    if (lastSelfMsg?.senderUid) {
      const realAcc = await prisma.zaloAccount.findFirst({
        where: { orgId: userOrgId, zaloUid: lastSelfMsg.senderUid, deletedAt: null },
        select: { id: true },
      });
      if (realAcc && realAcc.id !== conversation.zaloAccountId && zaloPool.getInstance(realAcc.id)?.api) {
        logger.info(`[chat] Auto-healed conversation ${conversation.id}: re-linked from ${conversation.zaloAccountId} to real sender account ${realAcc.id}`);
        await prisma.conversation
          .update({
            where: { id: conversation.id },
            data: { zaloAccountId: realAcc.id },
          })
          .catch(() => {});
        conversation.zaloAccountId = realAcc.id;
      }
    }
  } catch {}

  let instance = zaloPool.getInstance(conversation.zaloAccountId);
  if (instance?.api) {
    return { instance, accountId: conversation.zaloAccountId };
  }

  // If current account is disconnected/reconnected under a new ID, find active connected account
  const currentAcc = await prisma.zaloAccount.findUnique({
    where: { id: conversation.zaloAccountId },
    select: { zaloUid: true },
  });

  const activeAccount = currentAcc?.zaloUid
    ? await prisma.zaloAccount.findFirst({
        where: {
          orgId: userOrgId,
          status: 'connected',
          deletedAt: null,
          zaloUid: currentAcc.zaloUid,
        },
        orderBy: { lastConnectedAt: 'desc' },
      })
    : null;

  if (activeAccount && zaloPool.getInstance(activeAccount.id)?.api) {
    instance = zaloPool.getInstance(activeAccount.id);
    await prisma.conversation
      .update({
        where: { id: conversation.id },
        data: { zaloAccountId: activeAccount.id },
      })
      .catch(() => {});
    conversation.zaloAccountId = activeAccount.id;
    return { instance, accountId: activeAccount.id };
  }

  return null;
}

async function emitRateLimitNotification(io: any, userId: string, conversationId: string, warningText: string) {
  try {
    const notification = await prisma.notification.create({
      data: {
        id: randomUUID(),
        userId,
        type: 'rate_limit_warning',
        title: 'Cảnh báo an toàn Zalo',
        detail: warningText,
        conversationId,
      },
    });

    io?.emit(`notification:created:${userId}`, {
      notification: {
        id: 'db-' + notification.id,
        type: 'warning',
        title: notification.title,
        detail: notification.detail,
        priority: 'high',
        createdAt: notification.createdAt.toISOString(),
        conversationId,
      },
    });
  } catch (err) {
    logger.warn('[chat] Failed to create rate limit notification:', err);
  }
}

export async function chatRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authMiddleware);

  // ── Global unread message count (Role-scoped) ───────────────────────────
  app.get('/api/v1/chat/unread-count', async (request: FastifyRequest) => {
    const user = request.user!;
    const isAdmin = ['owner', 'admin'].includes(user.role);

    const where: any = {
      orgId: user.orgId,
      ...(isAdmin ? {} : { contact: { assignedUserId: user.id } }),
    };

    const [sumAgg, unreadConvCount] = await Promise.all([
      prisma.conversation.aggregate({
        where,
        _sum: { unreadCount: true },
      }),
      prisma.conversation.count({
        where: { ...where, unreadCount: { gt: 0 } },
      }),
    ]);

    return {
      unreadTotal: sumAgg._sum.unreadCount || 0,
      unreadConversations: unreadConvCount,
      role: user.role,
    };
  });

  // ── List conversations ───────────────────────────────────────────────────
  app.get(
    '/api/v1/conversations',
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;

      const {
        page = '1',
        limit = '50',
        search = '',
        accountId = '',
      } = request.query as QueryParams;

      const where: any = {
        orgId: user.orgId,
      };

      if (accountId) {
        where.zaloAccountId = accountId;
      }

      if (search) {
        where.contact = {
          OR: [
            {
              fullName: {
                contains: search,
                mode: 'insensitive',
              },
            },
            {
              zaloName: {
                contains: search,
                mode: 'insensitive',
              },
            },
            {
              phone: {
                contains: search,
              },
            },
          ],
        };
      }

      // NO ONE (including admins) should see 'other' contacts in the Chat list
      where.contact = {
        ...where.contact,
        contactType: { not: 'other' }
      };

      if (user.role === 'member') {
        where.contact.assignedUserId = user.id;
      }

      const [conversations, total] =
        await Promise.all([
          prisma.conversation.findMany({
            where,

            include: {
              contact: {
                include: {
                  assignedUser: {
                    select: {
                      id: true,
                      fullName: true,
                      email: true,
                    },
                  },
                },
              },

              zaloAccount: {
                select: {
                  id: true,
                  displayName: true,
                  zaloUid: true,
                },
              },

              messages: {
                take: 1,
                orderBy: {
                  sentAt: 'desc',
                },
                select: {
                  content: true,
                  contentType: true,
                  senderType: true,
                  sentAt: true,
                  isDeleted: true,
                },
              },
            },

            orderBy: [
              { isPinned: 'desc' },
              { pinnedAt: 'desc' },
              { lastMessageAt: 'desc' },
            ],

            ...(parseInt(limit) > 0
              ? {
                  skip: (parseInt(page) - 1) * parseInt(limit),
                  take: parseInt(limit),
                }
              : {}),
          }),

          prisma.conversation.count({
            where,
          }),
        ]);

      return {
        conversations,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
      };
    },
  );

  // ── Get single conversation ─────────────────────────────────────────────
  app.get(
    '/api/v1/conversations/:id',
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;
      const { id } = request.params as {
        id: string;
      };

      const conversation =
        await prisma.conversation.findFirst({
          where: {
            id,
            orgId: user.orgId,
          },

          include: {
            contact: {
              include: {
                assignedUser: {
                  select: {
                    id: true,
                    fullName: true,
                    email: true,
                  },
                },
              },
            },

            zaloAccount: {
              select: {
                id: true,
                displayName: true,
                zaloUid: true,
                status: true,
              },
            },
          },
        });

      if (!conversation) {
        return reply
          .status(404)
          .send({
            error: 'Not found',
          });
      }

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      return conversation;
    },
  );

  // ── List messages ───────────────────────────────────────────────────────
  app.get(
    '/api/v1/conversations/:id/messages',
    {
      preHandler: requireZaloAccess('read'),
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;

      const { id } = request.params as {
        id: string;
      };

      const {
        page = '1',
        limit = '50',
        before = '',
      } = request.query as QueryParams;

      const conversation =
        await prisma.conversation.findFirst({
          where: {
            id,
            orgId: user.orgId,
          },

          select: {
            id: true,
            zaloAccountId: true,
            externalThreadId: true,
            threadType: true,
            unreadCount: true,
          },
        });

      if (!conversation) {
        return reply
          .status(404)
          .send({
            error: 'Conversation not found',
          });
      }

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      // On-demand thread sync: when viewing page 1 of a conversation, sync latest messages from Zalo
      if (page === '1' && !before && conversation.externalThreadId) {
        const api = zaloPool.getApi(conversation.zaloAccountId);
        if (api) {
          try {
            await Promise.race([
              syncConversationMessages(
                {
                  accountId: conversation.zaloAccountId,
                  api,
                  io: zaloPool.getIO(),
                  userInfoCache: zaloPool.getUserInfoCache(),
                },
                conversation.externalThreadId,
                conversation.threadType as any,
              ),
              new Promise((r) => setTimeout(r, 4000)),
            ]);
          } catch (err) {
            logger.warn(`[chat-routes] On-demand sync error for ${conversation.externalThreadId}:`, err);
          }
        }
      }

      const messageWhere: any = {
        conversationId: id,
      };

      if (before) {
        messageWhere.sentAt = {
          lt: new Date(before),
        };
      }

      const [messages, total] =
        await Promise.all([
          prisma.message.findMany({
            where: messageWhere,

            orderBy: {
              sentAt: 'desc',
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

            skip:
              (parseInt(page) - 1) *
              parseInt(limit),

            take: parseInt(limit),
          }),

          prisma.message.count({
            where: messageWhere,
          }),
        ]);

      return {
        messages: messages.reverse(),
        total,
        page: parseInt(page),
        limit: parseInt(limit),
      };
    },
  );

  // ── Get All Media / Files / Links in Conversation ────────────────────────
  app.get(
    '/api/v1/conversations/:id/media',
    {
      preHandler: requireZaloAccess('read'),
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;
      const { id } = request.params as {
        id: string;
      };

      const conversation = await prisma.conversation.findFirst({
        where: {
          id,
          orgId: user.orgId,
        },
        select: {
          id: true,
        },
      });

      if (!conversation) {
        return reply.status(404).send({
          error: 'Conversation not found',
        });
      }

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      const messages = await prisma.message.findMany({
        where: {
          conversationId: id,
          isDeleted: false,
          OR: [
            { contentType: { in: ['image', 'photo', 'video', 'file', 'document', 'link', 'rich'] } },
            { content: { contains: 'http' } },
            { content: { contains: 'href' } },
            { content: { contains: '.pdf' } },
            { content: { contains: '.doc' } },
            { content: { contains: '.xls' } },
            { content: { contains: '.zip' } },
            { content: { contains: '.rar' } },
            { content: { contains: '.mp4' } },
            { content: { contains: 'thumb' } },
            { content: { contains: 'params' } },
          ],
        },
        orderBy: {
          sentAt: 'desc',
        },
        select: {
          id: true,
          content: true,
          contentType: true,
          senderType: true,
          senderName: true,
          sentAt: true,
          createdAt: true,
          attachments: true,
        },
        take: 1000,
      });

      return {
        messages: messages.reverse(),
        total: messages.length,
      };
    },
  );

  // ── Send message ─────────────────────────────────────────────────────────
  app.post(
    '/api/v1/conversations/:id/messages',
    {
      preHandler: requireZaloAccess('chat'),
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;

      const { id } = request.params as {
        id: string;
      };

      const { content, contentType = 'text', isNote = false, replyToId } =
        request.body as {
          content: string;
          contentType?: string;
          isNote?: boolean;
          replyToId?: string;
        };

      if (!content?.trim()) {
        return reply
          .status(400)
          .send({
            error: 'Content required',
          });
      }

      const conversation =
        await prisma.conversation.findFirst({
          where: {
            id,
            orgId: user.orgId,
          },

          include: {
            zaloAccount: true,
            contact: true,
          },
        });

      if (!conversation) {
        return reply
          .status(404)
          .send({
            error: 'Conversation not found',
          });
      }

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      if (isNote) {
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: user.id },
            select: { fullName: true },
          });
          const senderName = dbUser?.fullName || user.email;

          const message = await prisma.message.create({
            data: {
              id: randomUUID(),
              conversationId: conversation.id,
              zaloMsgId: null,
              senderType: 'self',
              senderUid: user.id,
              senderName,
              content: content.trim(),
              contentType: 'text',
              attachments: [],
              isNote: true,
              replyToId: replyToId || null,
              repliedByUserId: user.id,
              sentAt: new Date(),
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

          await prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              lastMessageAt: message.sentAt,
              isReplied: true,
              unreadCount: 0,
            },
          });

          // Handle mentions asynchronously
          handleMentions(content.trim(), conversation.id, senderName, user.id, user.orgId, request.server);

          const io = (request.server as any).io;
          io?.emit('chat:message', {
            accountId: conversation.zaloAccountId,
            message,
            conversationId: conversation.id,
          });

          return {
            success: true,
            message,
          };
        } catch (err) {
          logger.error('[chat] Create internal note error:', err);
          return reply.status(500).send({ error: 'Failed to create internal note' });
        }
      }

      if (replyToId) {
        pendingReplies.set(conversation.id, replyToId);
      }

      // Track CRM user who triggered this send so incoming socket/sync event preserves repliedBy
      try {
        const dbUser = await prisma.user.findUnique({
          where: { id: user.id },
          select: { fullName: true },
        });
        const senderDisplayName = dbUser?.fullName || user.email;
        pendingSenders.set(conversation.id, {
          userId: user.id,
          fullName: senderDisplayName,
          timestamp: Date.now(),
        });
      } catch {}

      const resolved = await getOrResolveActiveZaloInstance(conversation, user.orgId);
      if (!resolved?.instance?.api) {
        return reply.status(400).send({
          error: 'Tài khoản Zalo chưa kết nối. Vui lòng kết nối lại tài khoản để tiếp tục nhắn tin.',
        });
      }
      const instance = resolved.instance;

      // Rate limit warning check (do not block)
      const limits =
        zaloRateLimiter.checkLimits(
          conversation.zaloAccountId,
        );

      try {
        const threadId =
          conversation.externalThreadId || '';

        // zca-js:
        // 0 = User
        // 1 = Group
        const threadType =
          conversation.threadType === 'group'
            ? 1
            : 0;

        zaloRateLimiter.recordSend(
          conversation.zaloAccountId,
        );

        let quotePayload: any = undefined;
        if (replyToId) {
          try {
            const parentMsg = await prisma.message.findUnique({
              where: { id: replyToId }
            });
            if (parentMsg && parentMsg.zaloMsgId) {
              const ZALO_MSG_TYPE_MAP: Record<string, string> = {
                text: 'webchat',
                image: 'chat.photo',
                video: 'chat.video.msg',
                file: 'share.file',
                document: 'share.file',
                voice: 'chat.voice',
                sticker: 'chat.sticker',
                gif: 'chat.gif',
                link: 'chat.link',
                location: 'chat.location.new',
              };
              const zaloMsgType = ZALO_MSG_TYPE_MAP[parentMsg.contentType] || 'webchat';
              let quoteContent: any = parentMsg.content || '';
              if (zaloMsgType !== 'webchat') {
                if (typeof quoteContent === 'string' && quoteContent.trim().startsWith('{')) {
                  try {
                    quoteContent = JSON.parse(quoteContent);
                  } catch {}
                } else if (zaloMsgType === 'chat.photo') {
                  const atts = Array.isArray(parentMsg.attachments) ? (parentMsg.attachments as any[]) : [];
                  const imgAtt = atts.find((a) => a && typeof a === 'object' && (a.url || a.href || a.originalUrl));
                  const imgUrl = (typeof quoteContent === 'string' && quoteContent.startsWith('http') ? quoteContent : '') || imgAtt?.originalUrl || imgAtt?.url || imgAtt?.href || '';
                  if (imgUrl) {
                    quoteContent = { title: '', description: '', href: imgUrl, thumb: imgUrl };
                  }
                }
              }
              quotePayload = {
                content: quoteContent,
                msgType: zaloMsgType,
                propertyExt: undefined,
                uidFrom: parentMsg.senderUid,
                msgId: parentMsg.zaloMsgId,
                cliMsgId: getMessageCliMsgId(parentMsg) || parentMsg.zaloMsgId,
                ts: String(parentMsg.sentAt.getTime()),
                ttl: 0
              };
            }
          } catch (err) {
            logger.error('[chat] Failed to build reply quote payload:', err);
          }
        }

        // Build Zalo API mentions array from @mentions in message content
        let mentionsPayload: { pos: number; uid: string; len: number; type?: number }[] | undefined;
        if (contentType === 'text' && !isNote) {
          try {
            const trimmedContent = content.trim();
            const recentSenders = await prisma.message.findMany({
              where: {
                conversationId: conversation.id,
                senderType: 'contact',
                senderName: { not: null },
                senderUid: { not: null },
              },
              select: { senderName: true, senderUid: true },
              distinct: ['senderUid'],
            });

            const senderMap = new Map<string, string>();
            for (const s of recentSenders) {
              if (s.senderName && s.senderUid) {
                senderMap.set(s.senderName.toLowerCase(), s.senderUid);
              }
            }

            // Include contact name if available
            if (conversation.contact?.fullName && conversation.contact?.zaloUid) {
              senderMap.set(conversation.contact.fullName.toLowerCase(), conversation.contact.zaloUid);
            }

            mentionsPayload = [];

            // 1. Check for @all / @tất cả
            const allRegex = /(?<=^|\s)@(all|tất cả)(?=\s|$|[.,!?:;])/gi;
            let allMatch;
            while ((allMatch = allRegex.exec(trimmedContent)) !== null) {
              mentionsPayload.push({
                pos: allMatch.index,
                uid: '-1',
                len: allMatch[0].length,
                type: 0,
              });
            }

            // 2. Check for specific member names
            for (const [name, uid] of senderMap.entries()) {
              const escapedName = name.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
              const regex = new RegExp(`(?<=^|\\s)@${escapedName}(?=\\s|$|[.,!?:;])`, 'gi');
              let match;
              while ((match = regex.exec(trimmedContent)) !== null) {
                mentionsPayload.push({
                  pos: match.index,
                  uid: uid,
                  len: match[0].length,
                  type: 0,
                });
              }
            }

            // Sort mentions by position
            mentionsPayload.sort((a, b) => a.pos - b.pos);

            if (mentionsPayload.length === 0) {
              mentionsPayload = undefined;
            }
          } catch (err) {
            logger.error('[chat] Failed to build mentions payload:', err);
          }
        }

        let sendPayload: any = {
          msg: content.trim(),
          quote: quotePayload,
          mentions: mentionsPayload,
        };
        
        // Mở rộng hỗ trợ gửi sticker/ảnh nếu có contentType
        if (contentType === 'sticker') {
          let stickerPayload: any = null;
          try {
            const parsed = typeof content === 'string' ? JSON.parse(content) : content;
            stickerPayload = {
              id: Number(parsed.id || parsed.stickerId || parsed.sticker_id),
              cateId: Number(parsed.cateId || parsed.cate_id || 0),
              type: Number(parsed.type ?? 1),
            };
          } catch (e) {
            stickerPayload = {
              id: Number(content.trim()),
              cateId: 0,
              type: 1,
            };
          }

          // If cateId or type missing/invalid, fetch detail via getStickersDetail
          if ((!stickerPayload.cateId || !stickerPayload.type) && instance?.api?.getStickersDetail) {
            try {
              const details = await instance.api.getStickersDetail([stickerPayload.id]);
              if (details && details[0]) {
                if (!stickerPayload.cateId && details[0].cateId) stickerPayload.cateId = Number(details[0].cateId);
                if (!stickerPayload.type && details[0].type) stickerPayload.type = Number(details[0].type);
              }
            } catch (err) {
              logger.warn(`[chat] Failed to fetch missing sticker details for ${stickerPayload.id}:`, err);
            }
          }

          logger.info(`[chat] Sending sticker to thread ${threadId} (type ${threadType}):`, stickerPayload);
          await instance.api.sendSticker(stickerPayload, threadId, threadType);
        } else if (contentType === 'image' || contentType === 'file') {
          const fileOrImgUrl = content.trim();
          const rawName = fileOrImgUrl.split('/').pop()?.split('?')[0] || (contentType === 'image' ? 'image.jpg' : 'file.bin');
          const uploadId = randomUUID();
          const tempDir = path.join(os.tmpdir(), 'ocms-uploads', uploadId);
          await fs.promises.mkdir(tempDir, { recursive: true });
          const tempFilePath = path.join(tempDir, rawName);

          try {
            let localSourcePath: string | null = null;
            if (fileOrImgUrl.includes('/uploads/')) {
              const uploadRel = fileOrImgUrl.split('/uploads/')[1]?.split('?')[0];
              if (uploadRel) {
                const candidate = path.join(config.uploadDir, uploadRel);
                if (fs.existsSync(candidate)) {
                  localSourcePath = candidate;
                }
              }
            }

            if (localSourcePath) {
              await fs.promises.copyFile(localSourcePath, tempFilePath);
            } else {
              const fetchRes = await fetch(fileOrImgUrl);
              if (!fetchRes.ok) throw new Error(`Failed to fetch file URL: ${fetchRes.statusText}`);
              const arrayBuffer = await fetchRes.arrayBuffer();
              await fs.promises.writeFile(tempFilePath, Buffer.from(arrayBuffer));
            }

            await instance.api.sendMessage(
              {
                msg: '',
                attachments: [tempFilePath],
              },
              threadId,
              threadType,
            );
          } finally {
            fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
          }
        } else {
           await instance.api.sendMessage(
            sendPayload,
            threadId,
            threadType,
          );
        }

        /**
         * The actual message will be returned to the
         * frontend through Socket.IO by zalo-listener-factory.
         */
        if (limits.warning) {
          emitRateLimitNotification((app as any).io, user.id, conversation.id, limits.warning).catch(() => {});
        }

        return {
          success: true,
          warning: limits.warning,
        };
      } catch (err) {
        logger.error(
          '[chat] Send message error:',
          err,
        );

        return reply
          .status(500)
          .send({
            error: 'Failed to send message',
          });
      }
    },
  );

  // ── Upload and send attachment (image/video/file) ───────────────────────
  app.post(
    '/api/v1/conversations/:id/upload',
    {
      preHandler: requireZaloAccess('chat'),
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;
      const { id } = request.params as { id: string };

      const data = await request.file();
      if (!data) {
        return reply.status(400).send({ error: 'No file uploaded' });
      }

      const conversation = await prisma.conversation.findFirst({
        where: { id, orgId: user.orgId },
        include: { zaloAccount: true },
      });

      if (!conversation) {
        return reply.status(404).send({ error: 'Conversation not found' });
      }

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      const resolved = await getOrResolveActiveZaloInstance(conversation, user.orgId);
      if (!resolved?.instance?.api) {
        return reply.status(400).send({ error: 'Tài khoản Zalo chưa kết nối' });
      }
      const instance = resolved.instance;

      // Rate limit warning check (do not block)
      const limits = zaloRateLimiter.checkLimits(conversation.zaloAccountId);

      // Save file to temp directory preserving original filename
      const originalName = data.filename || `file_${Date.now()}`;
      const uploadId = randomUUID();
      const tempDir = path.join(os.tmpdir(), 'ocms-uploads', uploadId);
      await fs.promises.mkdir(tempDir, { recursive: true });
      const tempFilePath = path.join(tempDir, originalName);

      try {
        // Write uploaded stream to temp file
        await pipeline(data.file, fs.createWriteStream(tempFilePath));

        const threadId = conversation.externalThreadId || '';
        const threadType = conversation.threadType === 'group' ? 1 : 0;

        zaloRateLimiter.recordSend(conversation.zaloAccountId);

        // Track CRM user who triggered this upload so incoming socket/sync event preserves repliedBy
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: user.id },
            select: { fullName: true },
          });
          const senderDisplayName = dbUser?.fullName || user.email;
          pendingSenders.set(conversation.id, {
            userId: user.id,
            fullName: senderDisplayName,
            timestamp: Date.now(),
          });
        } catch {}

        // Send via zca-js with attachments
        await instance.api.sendMessage(
          {
            msg: '',
            attachments: [tempFilePath],
          },
          threadId,
          threadType,
        );

        /**
         * The actual message will be returned to the
         * frontend through Socket.IO by zalo-listener-factory.
         */
        if (limits.warning) {
          emitRateLimitNotification((app as any).io, user.id, conversation.id, limits.warning).catch(() => {});
        }

        return { success: true, warning: limits.warning };
      } catch (err) {
        logger.error('[chat] Upload/send attachment error:', err);
        return reply.status(500).send({ error: 'Failed to send attachment' });
      } finally {
        // Clean up temp directory
        fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  );

  // ── Proxy download file with original filename ─────────────────────────
  // ── Proxy download file with 3-Tier Architecture (Tier 1: VM -> Tier 2: NAS -> Tier 3: Zalo CDN) ──
  // ── Proxy download file with 3-Tier Architecture (Tier 1: VM -> Tier 2: NAS -> Tier 3: Zalo CDN) ──
  const handleDownloadFile = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const { url, filename } = request.query as { url?: string; filename?: string };
    if (!url) {
      return reply.status(400).send({ error: 'URL required' });
    }

    // A. Handle internal media attachment URLs passed to download (e.g. /api/v1/media/messages/:id/attachment/:idx)
    const mediaMatch = url.match(/\/media\/messages\/([a-zA-Z0-9_-]+)(?:\/attachment\/(\d+))?/);
    if (mediaMatch) {
      try {
        const messageId = mediaMatch[1];
        const attachmentIndex = parseInt(mediaMatch[2] || '0', 10);
        const message = await prisma.message.findUnique({
          where: { id: messageId },
          select: { id: true, content: true, attachments: true, contentType: true },
        });

        if (message) {
          const attachments = Array.isArray(message.attachments) ? (message.attachments as any[]) : [];
          const mediaAttachments = attachments.filter((a) => a && typeof a === 'object' && (a.localKey || a.url || a.href || a.thumbUrl || a.originalUrl));
          const rawAtt = attachments[attachmentIndex];
          const targetAtt =
            rawAtt && typeof rawAtt === 'object' && (rawAtt.localKey || rawAtt.url || rawAtt.originalUrl || rawAtt.href)
              ? rawAtt
              : (mediaAttachments[attachmentIndex] || mediaAttachments[0] || {});

          let contentUrl = '';
          let contentTitle = '';
          if (message.content && typeof message.content === 'string') {
            if (message.content.startsWith('{')) {
              try {
                const p = JSON.parse(message.content);
                const params = typeof p.params === 'string' ? JSON.parse(p.params) : p.params;
                contentTitle = p.title || p.name || p.fileName || params?.fileName || params?.title || '';
                contentUrl = p.href || p.url || p.downloadUrl || p.hdUrl || p.thumb || '';
                if (!contentUrl && params?.hd) contentUrl = params.hd;
              } catch {}
            } else if (message.content.startsWith('http')) {
              contentUrl = message.content.trim();
            }
          }

          const preferredName = filename || targetAtt?.fileName || targetAtt?.title || contentTitle;
          const remoteUrl = targetAtt?.originalUrl || targetAtt?.url || targetAtt?.href || contentUrl;

          // Check Tier 1 & 2 by localKey
          if (targetAtt?.localKey) {
            const found = mediaService.findMediaInTiers(targetAtt.localKey, preferredName);
            if (found && fs.existsSync(found.fullPath)) {
              const mimeType = found.mimeType || resolveStandardMimeType(found.fullPath);
              const dlName = (preferredName && preferredName.includes('.')) ? preferredName : found.fileName;
              const safeFilename = encodeURIComponent(dlName).replace(/['()]/g, escape);
              const asciiFilename = dlName.replace(/[^\x20-\x7E]/g, '_');
              reply.header('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${safeFilename}`);
              reply.header('Content-Type', mimeType);
              reply.header('Content-Length', found.sizeBytes);
              reply.header('X-Storage-Tier', found.tier);
              return reply.send(fs.createReadStream(found.fullPath));
            }
          }

          // Fallback to Tier 3 download from remote CDN
          if (remoteUrl && typeof remoteUrl === 'string' && remoteUrl.startsWith('http')) {
            const saved = await mediaService.downloadAndSave(remoteUrl, preferredName, { forceDownload: true });
            if (saved && fs.existsSync(saved.fullPath)) {
              const mimeType = saved.mimeType || resolveStandardMimeType(saved.fullPath);
              const dlName = (preferredName && preferredName.includes('.')) ? preferredName : saved.fileName;
              const safeFilename = encodeURIComponent(dlName).replace(/['()]/g, escape);
              const asciiFilename = dlName.replace(/[^\x20-\x7E]/g, '_');
              reply.header('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${safeFilename}`);
              reply.header('Content-Type', mimeType);
              reply.header('Content-Length', saved.sizeBytes);
              reply.header('X-Storage-Tier', 'zalo-saved');
              return reply.send(fs.createReadStream(saved.fullPath));
            }
          }
        }
      } catch (err: any) {
        logger.error('[chat:download] Failed to resolve internal media attachment:', err);
      }
    }

    // 1. TIER 1 (VM) & TIER 2 (NAS): Check if already downloaded/archived!
    const existing = mediaService.findMediaInTiers(url, filename);
    if (existing && fs.existsSync(existing.fullPath)) {
      logger.info(`[chat:download] Serving file from Tier ${existing.tier.toUpperCase()} (${existing.fullPath})`);
      const mimeType = existing.mimeType || resolveStandardMimeType(existing.fullPath);
      const dlName = (filename && filename.includes('.')) ? filename : existing.fileName;
      const safeFilename = encodeURIComponent(dlName).replace(/['()]/g, escape);
      const asciiFilename = dlName.replace(/[^\x20-\x7E]/g, '_');

      reply.header(
        'Content-Disposition',
        `attachment; filename="${asciiFilename}"; filename*=UTF-8''${safeFilename}`,
      );
      reply.header('Content-Type', mimeType);
      reply.header('Content-Length', existing.sizeBytes);
      reply.header('X-Storage-Tier', existing.tier);

      return reply.send(fs.createReadStream(existing.fullPath));
    }

    // 2. TIER 3 (Zalo CDN): Fetch from remote Zalo CDN, then save to VM and mirror to NAS!
    try {
      logger.info(`[chat:download] Tier 1 & 2 missed. Fetching from Tier 3 Zalo CDN: ${url}`);
      const saved = await mediaService.downloadAndSave(url, filename);
      if (saved && fs.existsSync(saved.fullPath)) {
        const mimeType = saved.mimeType || resolveStandardMimeType(saved.fullPath);
        const dlName = (filename && filename.includes('.')) ? filename : saved.fileName;
        const safeFilename = encodeURIComponent(dlName).replace(/['()]/g, escape);
        const asciiFilename = dlName.replace(/[^\x20-\x7E]/g, '_');

        reply.header(
          'Content-Disposition',
          `attachment; filename="${asciiFilename}"; filename*=UTF-8''${safeFilename}`,
        );
        reply.header('Content-Type', mimeType);
        reply.header('Content-Length', saved.sizeBytes);
        reply.header('X-Storage-Tier', 'zalo-saved');

        return reply.send(fs.createReadStream(saved.fullPath));
      }

      // If downloadAndSave failed (Zalo CDN link expired or HTTP error)
      return reply.status(410).send({
        error: 'Tập tin đã hết hạn trên Zalo và không tìm thấy bản lưu trên Máy ảo hoặc NAS.',
        expiredUrl: url,
      });
    } catch (err: any) {
      logger.error('[chat] File 3-tier proxy download error:', err);
      return reply.status(500).send({ error: 'Download error' });
    }
  };

  app.get('/api/v1/files/download', handleDownloadFile);
  app.get('/api/v1/api/v1/files/download', handleDownloadFile);
  app.get('/files/download', handleDownloadFile);

  // ── Resolve File 3-Tier Storage & Metadata ─────────────────────────────
  app.get(
    '/api/v1/files/resolve-info',
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { url } = request.query as { url?: string };
      if (!url) {
        return reply.status(400).send({ error: 'URL required' });
      }

      // Check Tier 1 & Tier 2
      const existing = mediaService.findMediaInTiers(url);
      if (existing) {
        return reply.send({
          exists: true,
          tier: existing.tier, // 'vm' or 'nas'
          fileName: existing.fileName,
          sizeBytes: existing.sizeBytes,
          mimeType: existing.mimeType,
        });
      }

      // If not in VM/NAS, it's currently on Zalo CDN (Tier 3)
      return reply.send({
        exists: false,
        tier: 'zalo',
      });
    },
  );

  // ── Proxy stream video/audio with Range support & proper mime type ──────────
  app.get(
    '/api/v1/files/stream',
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const { url, type } = request.query as { url?: string; type?: string };
      if (!url) {
        return reply.status(400).send({ error: 'URL required' });
      }

      try {
        const range = request.headers.range;
        const fetchHeaders: Record<string, string> = {};
        if (range) {
          fetchHeaders['Range'] = range;
        }

        const response = await fetch(url, { headers: fetchHeaders });
        if (!response.ok && response.status !== 206) {
          return reply.status(response.status).send({ error: 'Failed to stream media from source' });
        }

        const mimeType = type || 'video/mp4';
        reply.header('Content-Type', mimeType);
        reply.header('Accept-Ranges', 'bytes');

        const contentRange = response.headers.get('content-range');
        if (contentRange) {
          reply.header('Content-Range', contentRange);
          reply.status(206);
        } else {
          reply.status(response.status);
        }

        const contentLength = response.headers.get('content-length');
        if (contentLength) {
          reply.header('Content-Length', contentLength);
        }

        const arrayBuffer = await response.arrayBuffer();
        return reply.send(Buffer.from(arrayBuffer));
      } catch (err) {
        logger.error('[chat] File proxy stream error:', err);
        return reply.status(500).send({ error: 'Stream error' });
      }
    },
  );

  // ── Mark conversation as read ────────────────────────────────────────────
  app.post(
    '/api/v1/conversations/:id/mark-read',
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;

      const { id } = request.params as {
        id: string;
      };

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      const conv = await prisma.conversation.findUnique({
        where: { id },
        select: { currentState: true },
      });

      const dataToUpdate: any = { unreadCount: 0 };
      let stateChanged = false;
      if (conv?.currentState === 'HUMAN_REQUESTED') {
        dataToUpdate.currentState = 'AI_PAUSED';
        stateChanged = true;
      }

      await prisma.conversation.updateMany({
        where: {
          id,
          orgId: user.orgId,
        },
        data: dataToUpdate,
      });

      if (stateChanged) {
        zaloPool.getIO()?.emit('chat:state_updated', {
          conversationId: id,
          currentState: 'AI_PAUSED',
        });
      }

      return {
        success: true,
      };
    },
  );

  // ── Pin / Unpin conversation & sync to Zalo Web ────────────────────────
  app.post(
    '/api/v1/conversations/:id/pin',
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;
      const { id } = request.params as { id: string };
      const { pinned } = request.body as { pinned: boolean };

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      const conv = await prisma.conversation.findFirst({
        where: { id, orgId: user.orgId },
      });

      if (!conv) {
        return reply.status(404).send({ error: 'Conversation not found' });
      }

      const isPinned = Boolean(pinned);
      const updated = await prisma.conversation.update({
        where: { id },
        data: {
          isPinned,
          pinnedAt: isPinned ? new Date() : null,
        },
        select: {
          id: true,
          isPinned: true,
          pinnedAt: true,
          zaloAccountId: true,
          externalThreadId: true,
          threadType: true,
        },
      });

      // Synchronize with Zalo Web via zca-js if account is connected
      if (conv.zaloAccountId && conv.externalThreadId) {
        const zaloApi = zaloPool.getApi(conv.zaloAccountId);
        if (zaloApi && typeof zaloApi.setPinnedConversations === 'function') {
          try {
            // ThreadType: 0 = User, 1 = Group
            const threadType = conv.threadType === 'group' ? 1 : 0;
            const cleanThreadId = conv.externalThreadId.replace(/^[ug]/, '');
            await zaloApi.setPinnedConversations(isPinned, cleanThreadId, threadType);
            logger.info(`[chat] Synced pin status (${isPinned}) to Zalo Web for thread ${cleanThreadId}`);
          } catch (zaloErr) {
            logger.warn(`[chat] Failed to sync pin status to Zalo Web for thread ${conv.externalThreadId}:`, zaloErr);
          }
        }
      }

      // Broadcast real-time event to clients
      zaloPool.getIO()?.emit('chat:conversation_pinned', {
        conversationId: id,
        isPinned: updated.isPinned,
        pinnedAt: updated.pinnedAt,
      });

      return {
        success: true,
        isPinned: updated.isPinned,
        pinnedAt: updated.pinnedAt,
      };
    },
  );

  // ── Search stickers via Zalo API ─────────────────────────────────────────
  app.get(
    '/api/v1/stickers',
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;
      const { accountId, keyword = 'nice' } = request.query as {
        accountId?: string;
        keyword?: string;
      };

      if (!accountId) {
        return reply.status(400).send({ error: 'accountId required' });
      }


      const instance = zaloPool.getInstance(accountId);
      if (!instance?.api) {
        return reply.status(400).send({ error: 'Zalo account not connected' });
      }

      try {
        const stickers = await instance.api.searchSticker(keyword);
        if (!stickers || stickers.length === 0) {
          return [];
        }

        const ids = stickers.map((s: any) => s.sticker_id || s.stickerId);
        const details = await instance.api.getStickersDetail(ids);
        return details;
      } catch (err) {
        logger.error('[chat] Search stickers error:', err);
        return reply.status(500).send({ error: 'Failed to fetch stickers' });
      }
    },
  );

  // ── Send / Remove Reaction on message ─────────────────────────────────
  app.post(
    '/api/v1/conversations/:id/messages/:msgId/reaction',
    {
      preHandler: requireZaloAccess('chat'),
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => {
      const user = request.user!;
      const { id, msgId } = request.params as {
        id: string;
        msgId: string;
      };

      const { icon } = request.body as {
        icon: string; // e.g. '/-heart', '/-strong', ':>', ':o', ':-((', ':-h', or '' to remove
      };

      const conversation = await prisma.conversation.findFirst({
        where: {
          id,
          orgId: user.orgId,
        },
        include: {
          zaloAccount: true,
        },
      });

      if (!conversation) {
        return reply.status(404).send({ error: 'Conversation not found' });
      }

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      const message = await prisma.message.findFirst({
        where: {
          OR: [
            { id: msgId, conversationId: id },
            { zaloMsgId: msgId, conversationId: id },
          ],
        },
      });

      if (!message) {
        return reply.status(404).send({ error: 'Message not found' });
      }

      const resolved = await getOrResolveActiveZaloInstance(conversation, user.orgId);
      if (!resolved?.instance?.api) {
        return reply.status(400).send({ error: 'Tài khoản Zalo chưa kết nối' });
      }
      const instance = resolved.instance;

      if (!message.zaloMsgId) {
        return reply.status(400).send({ error: 'Message does not have a Zalo message ID' });
      }

      try {
        const threadId = conversation.externalThreadId || '';
        // 0 = User, 1 = Group
        const threadType = conversation.threadType === 'group' ? 1 : 0;

        const cliMsgId = getMessageCliMsgId(message);
        const rType = getRTypeFromIcon(icon);
        const reactionPayload = icon ? { icon, rType, source: 6 } : '';

        logger.info(`[chat] addReaction sending to Zalo: icon="${icon}", rType=${rType}, msgId=${message.zaloMsgId}, cliMsgId=${cliMsgId}, threadId=${threadId}, type=${threadType}`);

        try {
          const apiRes = await instance.api.addReaction(reactionPayload as any, {
            data: {
              msgId: String(message.zaloMsgId),
              cliMsgId,
            },
            threadId,
            type: threadType,
          });
          logger.info(`[chat] addReaction Zalo response: ${JSON.stringify(apiRes)}`);
        } catch (apiErr) {
          logger.error(`[chat] addReaction Zalo API error:`, apiErr);
        }

        // Immediately persist reaction and broadcast via Socket.IO
        let updatedReactions = message.reactions;
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: user.id },
            select: { fullName: true },
          });
          const reactionSenderName = conversation.zaloAccount?.displayName || dbUser?.fullName || user.email;
          const reactionAvatarUrl = conversation.zaloAccount?.avatarUrl || undefined;

          let ownUid = conversation.zaloAccount?.zaloUid || '';
          try {
            if (instance?.api?.getOwnId) ownUid = await instance.api.getOwnId();
          } catch {}

          const reactionResult = await handleMessageReaction({
            accountId: conversation.zaloAccountId,
            msgId: message.zaloMsgId,
            cliMsgId,
            threadId,
            isGroup: conversation.threadType === 'group',
            icon,
            rType,
            senderUid: ownUid || user.id,
            senderName: reactionSenderName,
            avatarUrl: reactionAvatarUrl,
            isSelf: true,
          });
          if (reactionResult) {
            updatedReactions = reactionResult.reactions as any;
            const io = (request.server as any).io;
            io?.emit('chat:reaction', {
              accountId: conversation.zaloAccountId,
              conversationId: reactionResult.conversationId,
              messageId: reactionResult.messageId,
              zaloMsgId: reactionResult.zaloMsgId,
              reactions: reactionResult.reactions,
            });
          }
        } catch (handleErr) {
          logger.error('[chat] handleMessageReaction direct call error:', handleErr);
        }

        return {
          success: true,
          reactions: updatedReactions,
        };
      } catch (err: any) {
        logger.error('[chat] Add reaction error:', err);
        return reply.status(500).send({ error: err.message || 'Failed to add reaction' });
      }
    },
  );

  // ── Undo / Revoke Message on Zalo ──────────────────────────────────────
  app.post(
    '/api/v1/conversations/:id/messages/:messageId/undo',
    async (
      request: FastifyRequest<{
        Params: { id: string; messageId: string };
      }>,
      reply: FastifyReply,
    ) => {
      const user = request.user!;
      const { id, messageId } = request.params;

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden: You do not have access to this contact/conversation' });
      }

      const conversation = await prisma.conversation.findFirst({
        where: { id, orgId: user.orgId },
        include: { zaloAccount: true },
      });
      if (!conversation) {
        return reply.status(404).send({ error: 'Conversation not found' });
      }

      const message = await prisma.message.findFirst({
        where: { id: messageId, conversationId: id },
      });
      if (!message) {
        return reply.status(404).send({ error: 'Message not found' });
      }

      if (message.senderType !== 'self') {
        return reply.status(400).send({ error: 'Chỉ có thể thu hồi tin nhắn do chính bạn/nhân viên gửi' });
      }

      if (message.isDeleted) {
        return { success: true, message: 'Tin nhắn đã được thu hồi trước đó' };
      }

      if (!message.zaloMsgId) {
        return reply.status(400).send({ error: 'Tin nhắn chưa có Zalo Message ID để thu hồi' });
      }

      const resolved = await getOrResolveActiveZaloInstance(conversation, user.orgId);
      if (!resolved || !resolved.instance?.api) {
        return reply.status(503).send({ error: 'Tài khoản Zalo hiện không kết nối' });
      }

      const instance = resolved.instance;
      const threadId = conversation.externalThreadId || '';
      // 0 = User, 1 = Group
      const threadType = conversation.threadType === 'group' ? 1 : 0;
      const cliMsgId = getMessageCliMsgId(message) || message.zaloMsgId;

      try {
        if (typeof instance.api.undo === 'function') {
          await instance.api.undo(
            {
              msgId: String(message.zaloMsgId),
              cliMsgId,
            },
            threadId,
            threadType,
          );
        } else {
          logger.warn(`[chat] instance.api.undo is not available`);
        }
      } catch (undoErr: any) {
        logger.error(`[chat] Zalo API undo error:`, undoErr);
        const errMsg = undoErr?.message || '';
        if (errMsg.includes('expired') || errMsg.includes('214') || errMsg.includes('213')) {
          return reply.status(400).send({ error: 'Tin nhắn đã quá thời gian cho phép thu hồi trên Zalo (thường trong 24 giờ)' });
        }
        return reply.status(500).send({ error: `Lỗi thu hồi Zalo: ${errMsg || 'Không thể thu hồi tin nhắn'}` });
      }

      // Delete message from database completely (yêu cầu: xóa tin nhắn khỏi DB luôn đối với tin của chúng ta thu hồi)
      await prisma.message.delete({
        where: { id: message.id },
      });

      // Broadcast socket event
      const io = (request.server as any).io;
      io?.emit('chat:deleted', {
        accountId: conversation.zaloAccountId,
        conversationId: conversation.id,
        msgId: String(message.zaloMsgId),
        messageId: message.id,
        deletedFromDb: true,
      });

      return {
        success: true,
        message: 'Đã thu hồi tin nhắn thành công',
      };
    },
  );

  // ── Get group info & avatar for a group conversation ────────────────────
  app.get(
    '/api/v1/conversations/:id/group-info',
    async (
      request: FastifyRequest<{ Params: { id: string } }>,
      reply: FastifyReply,
    ) => {
      const user = request.user!;
      const { id } = request.params;

      const conversation = await prisma.conversation.findFirst({
        where: { id, orgId: user.orgId },
        include: { contact: true, zaloAccount: true },
      });

      if (!conversation) {
        return reply.status(404).send({ error: 'Conversation not found' });
      }

      const hasAccess = await checkConversationContactAccess(id, user);
      if (!hasAccess) {
        return reply.status(403).send({ error: 'Forbidden' });
      }

      if (conversation.threadType !== 'group' || !conversation.externalThreadId) {
        return reply.status(400).send({ error: 'Not a group conversation' });
      }

      const groupId = conversation.externalThreadId;
      const instance = zaloPool.getInstance(conversation.zaloAccountId);

      if (!instance?.api) {
        // Fallback: return DB info if Zalo account instance is offline
        return {
          groupId,
          name: conversation.contact?.fullName || 'Nhóm Zalo',
          avatarUrl: conversation.contact?.avatarUrl || null,
          fullAvatarUrl: conversation.contact?.avatarUrl || null,
          desc: '',
          totalMember: 0,
          creatorId: '',
          adminIds: [],
          members: [],
          online: false,
        };
      }

      try {
        const result = await instance.api.getGroupInfo(groupId);
        const info = result?.gridInfoMap?.[groupId];

        if (!info) {
          return {
            groupId,
            name: conversation.contact?.fullName || 'Nhóm Zalo',
            avatarUrl: conversation.contact?.avatarUrl || null,
            fullAvatarUrl: conversation.contact?.avatarUrl || null,
            desc: '',
            totalMember: 0,
            creatorId: '',
            adminIds: [],
            members: [],
            online: true,
          };
        }

        const avatarUrl = info.avt || info.fullAvt || null;
        const fullAvatarUrl = info.fullAvt || info.avt || null;
        const groupName = info.name || conversation.contact?.fullName || 'Nhóm Zalo';

        // Update contact in DB if changed
        if (conversation.contactId) {
          await prisma.contact
            .update({
              where: { id: conversation.contactId },
              data: {
                fullName: groupName,
                ...(avatarUrl ? { avatarUrl } : {}),
              },
            })
            .catch(() => {});
        }

        const members = (info.currentMems || []).map((m: any) => ({
          uid: String(m.id || ''),
          name: m.dName || m.zaloName || 'Thành viên',
          zaloName: m.zaloName || '',
          avatarUrl: m.avatar || m.avatar_25 || null,
          type: m.type,
        }));

        return {
          groupId,
          name: groupName,
          desc: info.desc || '',
          avatarUrl,
          fullAvatarUrl,
          totalMember: info.totalMember || (info.memberIds ? info.memberIds.length : members.length),
          creatorId: info.creatorId || '',
          adminIds: info.adminIds || [],
          members,
          online: true,
        };
      } catch (err) {
        logger.warn(`[chat] Failed to fetch live group info for ${groupId}:`, err);
        return {
          groupId,
          name: conversation.contact?.fullName || 'Nhóm Zalo',
          avatarUrl: conversation.contact?.avatarUrl || null,
          fullAvatarUrl: conversation.contact?.avatarUrl || null,
          desc: '',
          totalMember: 0,
          creatorId: '',
          adminIds: [],
          members: [],
          online: false,
        };
      }
    },
  );
}

async function handleMentions(content: string, conversationId: string, senderName: string, senderId: string, orgId: string, server: any) {
  try {
    const users = await prisma.user.findMany({
      where: { orgId, isActive: true },
      select: { id: true, fullName: true, email: true }
    });

    const io = server.io;

    for (const u of users) {
      if (u.id === senderId) continue;

      const nameToMatch = u.fullName || u.email;
      if (!nameToMatch) continue;
      const escapedName = nameToMatch.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
      const regex = new RegExp(`(?<=^|\\s)@${escapedName}(?=\\s|$|[.,!?:;])`, 'i');

      if (regex.test(content)) {
        const notification = await prisma.notification.create({
          data: {
            id: randomUUID(),
            userId: u.id,
            type: 'mention',
            title: 'Bạn được nhắc đến',
            detail: `${senderName} đã nhắc đến bạn trong một ghi chú cuộc trò chuyện.`,
            conversationId,
          }
        });

        io?.emit(`notification:created:${u.id}`, {
          notification: {
            id: 'db-' + notification.id,
            type: 'info',
            title: notification.title,
            detail: notification.detail,
            priority: 'high',
            createdAt: notification.createdAt.toISOString(),
            conversationId,
          }
        });
      }
    }
  } catch (err) {
    logger.error('[chat] Handle mentions error:', err);
  }
}