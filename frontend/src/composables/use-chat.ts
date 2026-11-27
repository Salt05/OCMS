import { ref, computed } from 'vue';
import { api } from '@/api/index';
import { io, Socket } from 'socket.io-client';
import type { Contact } from '@/composables/use-contacts';
import { useAuthStore } from '@/stores/auth';
import { isCallMessage, getCallInfo, isVideoPayload } from '@/utils/call-helpers';

interface ZaloAccount {
  id: string;
  displayName: string | null;
  avatarUrl?: string | null;
}

interface ConversationMessage {
  content: string | null;
  contentType: string;
  senderType: string;
  sentAt: string;
  isDeleted: boolean;
}

export interface Conversation {
  id: string;
  threadType: 'user' | 'group';
  contact: Contact | null;
  zaloAccount: ZaloAccount | null;
  lastMessageAt: string | null;
  unreadCount: number;
  isReplied: boolean;
  isPinned?: boolean;
  pinnedAt?: string | null;
  aiActive?: boolean;
  aiPaused?: boolean;
  pausedUntil?: string | null;
  handoffReason?: string | null;
  currentState?: string;
  contextStartMsgId?: string | null;
  contextEndMsgId?: string | null;
  contextStartedAt?: string | null;
  contextEndedAt?: string | null;
  messages?: ConversationMessage[];
}

export interface MessageReactionItem {
  icon: string;
  emoji: string;
  rType: number;
  uid: string;
  userName: string;
  avatarUrl?: string;
  isSelf: boolean;
  count?: number;
  updatedAt: string;
}
export interface Message {
  id: string;
  content: string | null;
  contentType: string;
  attachments?: any[];
  senderType: string;
  senderName: string | null;
  senderUid?: string | null;
  sentAt: string;
  isDeleted: boolean;
  isAi?: boolean;
  zaloMsgId: string | null;
  isNote?: boolean;
  replyToId?: string | null;
  replyTo?: {
    id: string;
    senderName: string | null;
    content: string | null;
    contentType: string;
    attachments?: any[];
    isNote?: boolean;
  } | null;
  repliedBy?: {
    id: string;
    fullName: string | null;
    email: string | null;
  } | null;
  reactions?: MessageReactionItem[];
  status?: 'sending' | 'sent' | 'failed';
  tempId?: string;
  errorMessage?: string;
  pendingFile?: File;
}
function sortMessagesChronologically(msgs: Message[]): Message[] {
  return msgs.slice().sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime());
}

/** Helper to extract sticker ID from message content for reliable comparison */
function extractStickerId(raw: any): string {
  if (!raw) return '';
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return String(parsed.id || parsed.stickerId || parsed.sticker_id || '');
  } catch {
    return String(raw).trim();
  }
}

/** Helper to extract URL from message content or JSON object for reliable comparison */
function extractLinkOrUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const str = raw.trim();
  if (!str) return null;
  if (/^https?:\/\/[^\s]+$/i.test(str)) {
    return str;
  }
  if (str.startsWith('{')) {
    try {
      const parsed = JSON.parse(str);
      const url = parsed.href || parsed.url || parsed.link;
      if (typeof url === 'string' && /^https?:\/\//i.test(url.trim())) {
        return url.trim();
      }
      if (typeof parsed.title === 'string' && /^https?:\/\//i.test(parsed.title.trim())) {
        return parsed.title.trim();
      }
    } catch {}
  }
  const match = str.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0] : null;
}

/** Check if an unconfirmed optimistic message matches an incoming confirmed message */
function isOptimisticMatch(m: Message, incoming: Message): boolean {
  if (m.id === incoming.id) return true;
  if (m.zaloMsgId && incoming.zaloMsgId && m.zaloMsgId === incoming.zaloMsgId) return true;

  // An unconfirmed optimistic message has tempId, or opt- id, or null zaloMsgId
  const isOptimistic = (!!m.tempId || m.id.startsWith('opt-') || (!m.isNote && !m.zaloMsgId)) && m.senderType === 'self';
  if (!isOptimistic || incoming.senderType !== 'self') return false;

  // Internal notes must strictly match notes
  if (Boolean(m.isNote) !== Boolean(incoming.isNote)) return false;

  const isTextOrLinkM = !m.contentType || m.contentType === 'text' || m.contentType === 'link';
  const isTextOrLinkInc = !incoming.contentType || incoming.contentType === 'text' || incoming.contentType === 'link';

  // 1. Text / Link / Note match:
  if (isTextOrLinkM && isTextOrLinkInc) {
    if (m.content?.trim() === incoming.content?.trim()) {
      return true;
    }
    const urlM = extractLinkOrUrl(m.content);
    const urlInc = extractLinkOrUrl(incoming.content);
    const normalizeUrl = (u: string) => u.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (urlM && urlInc && (urlM === urlInc || normalizeUrl(urlM) === normalizeUrl(urlInc))) {
      return true;
    }
    if (urlM && (incoming.content?.includes(urlM) || (normalizeUrl(urlM) && incoming.content?.includes(normalizeUrl(urlM))))) {
      return true;
    }
    if (urlInc && (m.content?.includes(urlInc) || (normalizeUrl(urlInc) && m.content?.includes(normalizeUrl(urlInc))))) {
      return true;
    }
  }

  // 2. Sticker match:
  if (m.contentType === 'sticker' && incoming.contentType === 'sticker') {
    const id1 = extractStickerId(m.content);
    const id2 = extractStickerId(incoming.content);
    if (id1 && id2 && id1 === id2) {
      return true;
    }
    return Math.abs(new Date(incoming.sentAt).getTime() - new Date(m.sentAt).getTime()) < 60000;
  }

  // 3. Attachment / Image / File match:
  if (
    (m.contentType === 'image' || m.contentType === 'file') &&
    (incoming.contentType === 'image' || incoming.contentType === 'file') &&
    Math.abs(new Date(incoming.sentAt).getTime() - new Date(m.sentAt).getTime()) < 60000
  ) {
    return true;
  }

  // 4. General fallback: same content type (or both text/link) within 60s
  if (
    (m.contentType === incoming.contentType || (isTextOrLinkM && isTextOrLinkInc)) &&
    Math.abs(new Date(incoming.sentAt).getTime() - new Date(m.sentAt).getTime()) < 60000
  ) {
    return true;
  }

  return false;
}

/** Reconcile an incoming server message with an existing list (replacing matching optimistic msg or appending) */
function reconcileIncomingMessage(currentList: Message[], incoming: Message): Message[] {
  const optIndex = currentList.findIndex(m => isOptimisticMatch(m, incoming));
  if (optIndex !== -1) {
    const updated = [...currentList];
    updated[optIndex] = {
      ...incoming,
      status: 'sent',
      tempId: undefined, // Cleared so it won't match future incoming messages
    };
    return updated;
  }

  // Extra deduplication: Only drop if exact same message ID or zaloMsgId already exists
  const isDuplicate = currentList.some(m =>
    m.id === incoming.id ||
    (m.zaloMsgId && incoming.zaloMsgId && m.zaloMsgId === incoming.zaloMsgId)
  );
  if (!isDuplicate) {
    return sortMessagesChronologically([...currentList, { ...incoming, status: 'sent' }]);
  }
  return currentList;
}

function sortConversations(list: Conversation[]): Conversation[] {
  return list.sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    const timeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
    const timeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
    return timeB - timeA;
  });
}

export function useChat() {
  const conversations = ref<Conversation[]>([]);
  const selectedConvId = ref<string | null>(null);
  const messages = ref<Message[]>([]);
  const loadingConvs = ref(false);
  const loadingMoreConvs = ref(false);
  const convPage = ref(1);
  const hasMoreConvs = ref(true);
  const loadingMsgs = ref(false);
  const loadingMoreMsgs = ref(false);
  const sendingMsg = ref(false);
  const hasMoreMessages = ref(true);
  const searchQuery = ref('');
  const accountFilter = ref<string | null>(null);
  const rateLimitWarning = ref<string | null>(null);
  let socket: Socket | null = null;

  // In-memory cache of messages per conversation to make switching instantaneous
  const messagesCache = new Map<string, Message[]>();
  let activeConvRequestId = 0;

  const selectedConv = computed(() =>
    conversations.value.find(c => c.id === selectedConvId.value) || null,
  );

  async function fetchConversations(options?: { silent?: boolean, loadMore?: boolean }) {
    if (!options?.silent && !options?.loadMore) {
      loadingConvs.value = true;
    }
    if (options?.loadMore) {
      loadingMoreConvs.value = true;
    } else {
      convPage.value = 1;
      hasMoreConvs.value = true;
    }

    try {
      const res = await api.get('/conversations', {
        params: { limit: 100, page: convPage.value, search: searchQuery.value, accountId: accountFilter.value || undefined },
      });
      const fetched = res.data.conversations || [];
      if (fetched.length < 100) {
        hasMoreConvs.value = false;
      }
      
      if (options?.loadMore) {
        // Merge without duplicates just in case
        const existingIds = new Set(conversations.value.map(c => c.id));
        const newUnique = fetched.filter((c: Conversation) => !existingIds.has(c.id));
        conversations.value = sortConversations([...conversations.value, ...newUnique]);
      } else {
        conversations.value = sortConversations(fetched);
      }
    } catch (err) {
      console.error('Failed to fetch conversations:', err);
    } finally {
      if (!options?.silent && !options?.loadMore) {
        loadingConvs.value = false;
      }
      if (options?.loadMore) {
        loadingMoreConvs.value = false;
      }
    }
  }

  async function loadMoreConversations() {
    if (loadingMoreConvs.value || !hasMoreConvs.value || loadingConvs.value) return;
    convPage.value++;
    await fetchConversations({ loadMore: true });
  }

  async function selectConversation(convId: string | null) {
    if (selectedConvId.value && selectedConvId.value !== convId) {
      socket?.emit('conversation:leave', { conversationId: selectedConvId.value });
    }

    if (!convId) {
      selectedConvId.value = null;
      messages.value = [];
      return;
    }
    selectedConvId.value = convId;
    socket?.emit('conversation:join', { conversationId: convId });
    hasMoreMessages.value = true;

    // Turn off handoff effect immediately when staff enters this chat session
    const currentConv = conversations.value.find(c => c.id === convId);
    if (currentConv && currentConv.currentState === 'HUMAN_REQUESTED') {
      currentConv.currentState = 'AI_PAUSED';
    }

    // 1. Instant switch: Check cache first
    const cached = messagesCache.get(convId);
    if (cached && cached.length > 0) {
      messages.value = [...cached];
      loadingMsgs.value = false;
    } else {
      // Clear old messages and show spinner immediately for new conversation
      messages.value = [];
      loadingMsgs.value = true;
    }

    const requestId = ++activeConvRequestId;
    await fetchMessages(convId, requestId);

    if (requestId === activeConvRequestId) {
      // Fetch full conversation detail to populate contact CRM fields
      try {
        const convDetail = await api.get(`/conversations/${convId}`);
        const conv = conversations.value.find(c => c.id === convId);
        if (conv && convDetail.data.contact) {
          conv.contact = convDetail.data.contact;
          conversations.value = [...conversations.value];
        } else if (!conv && convDetail.data) {
          conversations.value = [convDetail.data, ...conversations.value];
        }
      } catch {
        // Non-critical — panel will show partial data from list
      }
      // Mark as read
      try {
        await api.post(`/conversations/${convId}/mark-read`);
        const conv = conversations.value.find(c => c.id === convId);
        if (conv) conv.unreadCount = 0;
      } catch {
        // Ignore mark-read errors
      }
    }
  }

  async function fetchMessages(convId: string, requestId?: number, options?: { silent?: boolean }) {
    const hasCache = (messagesCache.get(convId)?.length || 0) > 0;
    if (!hasCache && !options?.silent) {
      loadingMsgs.value = true;
    }
    try {
      const res = await api.get(`/conversations/${convId}/messages`, {
        params: { limit: 50 },
      });

      // Ignore stale requests if user rapidly switched conversations
      if (requestId !== undefined && requestId !== activeConvRequestId) {
        return;
      }

      const fetched = sortMessagesChronologically(res.data.messages || []);
      // Preserve any optimistic messages currently sending or failed in this conversation
      const optimistic = (messages.value || []).filter(
        m => (m.status === 'sending' || m.status === 'failed') && m.senderType === 'self'
      );

      let merged = fetched;
      if (optimistic.length > 0) {
        const nonDuplicated = optimistic.filter(opt => {
          return !fetched.some(f => isOptimisticMatch(opt, f));
        });
        merged = sortMessagesChronologically([...fetched, ...nonDuplicated]);
      }

      messages.value = merged;
      messagesCache.set(convId, merged);

      if ((res.data.messages || []).length < 50) {
        hasMoreMessages.value = false;
      }
    } catch (err) {
      console.error('Failed to fetch messages:', err);
    } finally {
      if (!options?.silent && (requestId === undefined || requestId === activeConvRequestId)) {
        loadingMsgs.value = false;
      }
    }
  }

  /**
   * Load older messages from DB for infinite scroll up
   */
  async function loadMoreMessages(): Promise<number> {
    if (!selectedConvId.value || loadingMoreMsgs.value || !hasMoreMessages.value) return 0;
    if (messages.value.length === 0) return 0;

    const oldestMessage = messages.value[0];
    loadingMoreMsgs.value = true;

    try {
      const res = await api.get(`/conversations/${selectedConvId.value}/messages`, {
        params: {
          limit: 30,
          before: oldestMessage.sentAt,
        },
      });

      const olderMessages: Message[] = res.data.messages || [];
      if (olderMessages.length === 0) {
        hasMoreMessages.value = false;
        return 0;
      }

      // Merge and deduplicate by id
      const existingIds = new Set(messages.value.map(m => m.id));
      const newUnique = olderMessages.filter(m => !existingIds.has(m.id));

      if (newUnique.length > 0) {
        messages.value = sortMessagesChronologically([...newUnique, ...messages.value]);
        if (selectedConvId.value) {
          messagesCache.set(selectedConvId.value, messages.value);
        }
      }

      if (olderMessages.length < 30) {
        hasMoreMessages.value = false;
      }

      return newUnique.length;
    } catch (err) {
      console.error('Failed to load more messages:', err);
      return 0;
    } finally {
      loadingMoreMsgs.value = false;
    }
  }

  async function sendMessage(content: string, contentType: string = 'text', isNote?: boolean, replyToId?: string, existingTempId?: string) {
    if (!selectedConvId.value || !content.trim()) return;

    let effectiveContentType = contentType;
    if (contentType === 'text' && !isNote && /^https?:\/\/[^\s]+$/i.test(content.trim())) {
      const clean = content.trim().split('?')[0].toLowerCase();
      const isDirectMedia = /\.(jpe?g|png|webp|gif|svg|bmp|mp4|mov|webm|mp3|m4a|wav|pdf|docx?|xlsx?|pptx?|zip|rar|7z)(\?|$)/i.test(clean) || clean.includes('chat-photo') || clean.includes('zfcloud.zdn.vn');
      if (!isDirectMedia) {
        effectiveContentType = 'link';
      }
    }

    const convId = selectedConvId.value;
    const authStore = useAuthStore();
    const currentUserName = authStore.user?.fullName || authStore.user?.email || 'Tôi';
    const tempId = existingTempId || `temp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    let replyToObj = null;
    if (replyToId) {
      const parent = messages.value.find(m => m.id === replyToId);
      if (parent) {
        replyToObj = {
          id: parent.id,
          senderName: parent.senderName,
          content: parent.content,
          contentType: parent.contentType,
          attachments: parent.attachments,
          isNote: parent.isNote,
        };
      }
    }

    // Build optimistic message
    const optimisticMsg: Message = {
      id: tempId,
      tempId,
      content: content.trim(),
      contentType: effectiveContentType,
      senderType: 'self',
      senderName: currentUserName,
      senderUid: authStore.user?.id || null,
      sentAt: new Date().toISOString(),
      isDeleted: false,
      isNote: !!isNote,
      replyToId: replyToId || null,
      replyTo: replyToObj,
      zaloMsgId: null,
      status: 'sending',
    };

    const existingIdx = messages.value.findIndex(m => m.id === tempId || m.tempId === tempId);
    if (existingIdx !== -1) {
      messages.value[existingIdx] = optimisticMsg;
      messages.value = [...messages.value];
    } else {
      messages.value = sortMessagesChronologically([...messages.value, optimisticMsg]);
    }
    messagesCache.set(convId, messages.value);
    sendingMsg.value = true;

    try {
      const res = await api.post(
        `/conversations/${convId}/messages`,
        {
          content: content.trim(),
          contentType: effectiveContentType,
          isNote,
          replyToId,
        },
        { timeout: 30000 }
      );

      if (res.data?.warning) {
        rateLimitWarning.value = res.data.warning;
      }

      // If note or server returns created message:
      if (res.data?.message) {
        const serverMsg = res.data.message;
        const idx = messages.value.findIndex(m => m.id === tempId || m.tempId === tempId);
        if (idx !== -1) {
          messages.value[idx] = { ...serverMsg, status: 'sent' };
          messages.value = [...messages.value];
          messagesCache.set(convId, messages.value);
        }
      } else {
        // Customer message: will be confirmed via socket, mark sent
        const idx = messages.value.findIndex(m => m.id === tempId || m.tempId === tempId);
        if (idx !== -1) {
          messages.value[idx].status = 'sent';
          messages.value = [...messages.value];
          messagesCache.set(convId, messages.value);
        }
      }
    } catch (err: any) {
      console.error('Failed to send message:', err);
      const idx = messages.value.findIndex(m => m.id === tempId || m.tempId === tempId);
      if (idx !== -1) {
        const errMsg = err.response?.data?.error || err.message || 'Lỗi gửi tin nhắn';
        messages.value[idx].status = 'failed';
        messages.value[idx].errorMessage = errMsg;
        messages.value = [...messages.value];
        messagesCache.set(convId, messages.value);
      }
    } finally {
      sendingMsg.value = false;
    }
  }

  function retrySendMessage(tempId: string) {
    const msg = messages.value.find(m => m.id === tempId || m.tempId === tempId);
    if (!msg || !msg.content) return;
    sendMessage(msg.content, msg.contentType, msg.isNote, msg.replyToId || undefined, tempId);
  }

  function removeOptimisticMessage(tempId: string) {
    if (!selectedConvId.value) return;
    messages.value = messages.value.filter(m => m.id !== tempId && m.tempId !== tempId);
    messagesCache.set(selectedConvId.value, messages.value);
  }

  async function sendAttachment(file: File, existingTempId?: string) {
    if (!selectedConvId.value) return;

    const convId = selectedConvId.value;
    const authStore = useAuthStore();
    const currentUserName = authStore.user?.fullName || authStore.user?.email || 'Tôi';
    const tempId = existingTempId || `temp_att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const isImg = file.type.startsWith('image/');
    let previewUrl = '';
    try {
      if (isImg) previewUrl = URL.createObjectURL(file);
    } catch {}

    const optimisticMsg: Message = {
      id: tempId,
      tempId,
      content: isImg ? JSON.stringify({ href: previewUrl, title: file.name }) : JSON.stringify({ title: file.name, size: file.size }),
      contentType: isImg ? 'image' : 'file',
      senderType: 'self',
      senderName: currentUserName,
      senderUid: authStore.user?.id || null,
      sentAt: new Date().toISOString(),
      isDeleted: false,
      isNote: false,
      zaloMsgId: null,
      status: 'sending',
      pendingFile: file,
    };

    const existingIdx = messages.value.findIndex(m => m.id === tempId || m.tempId === tempId);
    if (existingIdx !== -1) {
      messages.value[existingIdx] = optimisticMsg;
      messages.value = [...messages.value];
    } else {
      messages.value = sortMessagesChronologically([...messages.value, optimisticMsg]);
    }
    messagesCache.set(convId, messages.value);
    sendingMsg.value = true;

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await api.post(
        `/conversations/${convId}/upload`,
        formData,
        {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: 120000,
        },
      );

      if (res.data?.warning) {
        rateLimitWarning.value = res.data.warning;
      }

      const idx = messages.value.findIndex(m => m.id === tempId || m.tempId === tempId);
      if (idx !== -1) {
        messages.value[idx].status = 'sent';
        messages.value = [...messages.value];
        messagesCache.set(convId, messages.value);
      }
    } catch (err: any) {
      console.error('Failed to send attachment:', err);
      const idx = messages.value.findIndex(m => m.id === tempId || m.tempId === tempId);
      if (idx !== -1) {
        messages.value[idx].status = 'failed';
        messages.value[idx].errorMessage = err.response?.data?.error || err.message || 'Gửi tệp thất bại';
        messages.value = [...messages.value];
        messagesCache.set(convId, messages.value);
      }
      throw err;
    } finally {
      sendingMsg.value = false;
    }
  }

  function retrySendAttachment(tempId: string) {
    const msg = messages.value.find(m => m.id === tempId || m.tempId === tempId);
    if (!msg || !msg.pendingFile) return;
    sendAttachment(msg.pendingFile, tempId);
  }

  function initSocket() {
    socket = io({ transports: ['websocket', 'polling'] });
    const authStore = useAuthStore();

    // When socket connects or reconnects to backend, identify user and refresh conversations
    socket.on('connect', () => {
      socket?.emit('user:join', {
        userId: authStore.user?.id,
        orgId: authStore.user?.orgId,
        role: authStore.user?.role,
      });
      if (selectedConvId.value) {
        socket?.emit('conversation:join', { conversationId: selectedConvId.value });
      }
      fetchConversations();
    });

    socket.on('chat:message', (data: { message: Message; conversationId: string; contactId?: string; assignedUserId?: string | null }) => {
      const currentUser = authStore.user;
      const isAdmin = authStore.isAdmin;

      const isAssignedToMe = !!(currentUser?.id && data.assignedUserId && data.assignedUserId === currentUser.id);
      const isKnownInMyList = conversations.value.some(c => c.id === data.conversationId);
      const hasPermission = isAdmin || isAssignedToMe || isKnownInMyList;

      // Add to messages if viewing this conversation
      if (data.conversationId === selectedConvId.value) {
        messages.value = reconcileIncomingMessage(messages.value, data.message);
        messagesCache.set(data.conversationId, messages.value);
      } else {
        // Update cache if conversation is in cache
        const cached = messagesCache.get(data.conversationId);
        if (cached) {
          messagesCache.set(data.conversationId, reconcileIncomingMessage(cached, data.message));
        }
      }

      // Refresh conversation list to update last message / unread count only if user has permission
      if (hasPermission) {
        fetchConversations();
      }
      
      const isPushEnabled = localStorage.getItem('push_enabled') === 'true';
      if (isPushEnabled && data.message.senderType === 'contact' && hasPermission) {
        // Only play sound if document is hidden or viewing another conversation
        const isCurrentlyViewing = data.conversationId === selectedConvId.value;
        const shouldNotify = document.hidden || !isCurrentlyViewing;
        
        if (shouldNotify) {
          try {
            const audio = new Audio('/notification.ogg');
            audio.play().catch(e => console.error('Audio play failed:', e));
          } catch (err) {
            console.error('Audio play error:', err);
          }
          
          if (Notification.permission === 'granted' && document.hidden) {
            const sender = data.message.senderName || 'Tin nhắn mới';
            let text = 'Đã gửi một tin nhắn';
            if (data.message.contentType === 'video' || isVideoPayload(data.message.content)) {
              text = 'Đã gửi một video';
            } else if (!isVideoPayload(data.message.content) && (data.message.contentType === 'call' || isCallMessage(data.message))) {
              text = getCallInfo(data.message).snippet;
            } else if (data.message.contentType === 'bank_card' || data.message.content?.includes('zinstant.bankcard')) {
              text = 'Đã gửi thông tin tài khoản ngân hàng';
            } else if (data.message.contentType === 'contact_card' || (data.message.content?.includes('qrCodeUrl') && (data.message.content?.includes('recommened.user') || data.message.content?.includes('gUid')))) {
              text = 'Đã chia sẻ một danh thiếp liên hệ';
            } else if (data.message.contentType === 'text') {
              text = data.message.content || 'Đã gửi một tin nhắn';
            } else {
              text = 'Đã gửi một tệp đính kèm';
            }
            const pushNotif = new Notification(sender, {
              body: text,
              icon: '/favicon.svg'
            });
            pushNotif.onclick = () => {
              window.focus();
              selectConversation(data.conversationId);
              pushNotif.close();
            };
          }
        }
      }
    });

    socket.on('chat:deleted', (data: { msgId?: string; messageId?: string; deletedFromDb?: boolean }) => {
      const idx = messages.value.findIndex(m => (data.msgId && m.zaloMsgId === data.msgId) || (data.messageId && m.id === data.messageId));
      if (idx !== -1) {
        const msg = messages.value[idx];
        if (msg.senderType === 'self' || data.deletedFromDb) {
          // Tin nhắn của chúng ta thu hồi -> xóa hoàn toàn khỏi giao diện
          messages.value.splice(idx, 1);
        } else {
          // Tin nhắn khách hàng thu hồi -> giữ nguyên nội dung với trạng thái isDeleted
          msg.isDeleted = true;
        }
      }
    });

    socket.on('chat:reaction', (data: { messageId: string; zaloMsgId?: string; reactions: MessageReactionItem[] }) => {
      const msg = messages.value.find(m => m.id === data.messageId || (data.zaloMsgId && m.zaloMsgId === data.zaloMsgId));
      if (msg) {
        msg.reactions = data.reactions;
      }
    });

    // Instant unread badge refresh after reconnect (< 200ms)
    socket.on('chat:unread-marked', () => {
      fetchConversations();
    });

    // Background sync completion refresh
    socket.on('chat:inbox-synced', () => {
      fetchConversations();
    });

    // Real-time conversation state updates (e.g. green blinking border, AI paused handoff)
    socket.on('chat:state_updated', (data: {
      conversationId: string;
      currentState: string;
      aiPaused?: boolean;
      handoffReason?: string | null;
      pausedUntil?: string | null;
    }) => {
      const conv = conversations.value.find(c => c.id === data.conversationId);
      if (conv) {
        conv.currentState = data.currentState;
        if (data.aiPaused !== undefined) conv.aiPaused = data.aiPaused;
        if (data.handoffReason !== undefined) conv.handoffReason = data.handoffReason;
        if (data.pausedUntil !== undefined) conv.pausedUntil = data.pausedUntil;
      }
    });

    // Real-time AI context boundary updates
    socket.on('chat:context_boundary_updated', (data: {
      conversationId: string;
      contextStartMsgId?: string | null;
      contextEndMsgId?: string | null;
      contextStartedAt?: string | null;
      contextEndedAt?: string | null;
      currentState?: string;
    }) => {
      const conv = conversations.value.find(c => c.id === data.conversationId);
      if (conv) {
        if (data.contextStartMsgId !== undefined) conv.contextStartMsgId = data.contextStartMsgId;
        if (data.contextEndMsgId !== undefined) conv.contextEndMsgId = data.contextEndMsgId;
        if (data.contextStartedAt !== undefined) conv.contextStartedAt = data.contextStartedAt;
        if (data.contextEndedAt !== undefined) conv.contextEndedAt = data.contextEndedAt;
        if (data.currentState) conv.currentState = data.currentState;
      }
    });

    // Real-time Pinned status updates
    socket.on('chat:conversation_pinned', (data: {
      conversationId: string;
      isPinned: boolean;
      pinnedAt?: string | null;
    }) => {
      const conv = conversations.value.find(c => c.id === data.conversationId);
      if (conv) {
        conv.isPinned = data.isPinned;
        conv.pinnedAt = data.pinnedAt || null;
        conversations.value = sortConversations([...conversations.value]);
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }
  }

  function handleOnline() {
    fetchConversations();
  }

  async function sendReaction(messageId: string, icon: string) {
    if (!selectedConvId.value) return;

    // Optimistic UI update: show reaction instantly without waiting for network roundtrip
    const msg = messages.value.find(m => m.id === messageId || m.zaloMsgId === messageId);
    if (msg) {
      const authStore = useAuthStore();
      const currentUserId = authStore.user?.id || 'self';
      const currentUserName = authStore.user?.fullName || authStore.user?.email || 'Bạn';

      let currentReactions = Array.isArray(msg.reactions) ? [...msg.reactions] : [];

      if (!icon) {
        currentReactions = currentReactions.filter(r => !r.isSelf);
      } else {
        const emojiMap: Record<string, string> = {
          '/-heart': '❤️',
          '/-strong': '👍',
          ':>': '😆',
          ':o': '😲',
          ':-((': '😭',
          ':-h': '😡',
          ':-*': '😘',
          ":')": '😂',
          '/-rose': '🌹',
          '/-break': '💔',
          '/-weak': '👎',
          ';xx': '😍',
          ';-)': '😉',
          '/-bd': '🎂',
          '/-bome': '💣',
          '/-ok': '👌',
          '/-thanks': '🙏',
          ':))': '😁',
          '/-loveu': '🤟',
        };
        const emoji = emojiMap[icon] || icon;
        const selfName = selectedConv.value?.zaloAccount?.displayName || currentUserName;
        const selfAvatar = selectedConv.value?.zaloAccount?.avatarUrl;

        const existingSelfEmoji = currentReactions.find(r => r.isSelf && (r.emoji === emoji || r.icon === icon));
        if (existingSelfEmoji) {
          existingSelfEmoji.count = (existingSelfEmoji.count || 1) + 1;
        } else {
          currentReactions.push({
            icon,
            emoji,
            rType: 0,
            uid: selectedConv.value?.zaloAccount?.id || currentUserId,
            userName: selfName,
            avatarUrl: selfAvatar || undefined,
            isSelf: true,
            count: 1,
            updatedAt: new Date().toISOString(),
          });
        }
      }
      msg.reactions = currentReactions;
      messages.value = [...messages.value];
    }

    try {
      const res = await api.post(`/conversations/${selectedConvId.value}/messages/${messageId}/reaction`, {
        icon,
      });
      if (res.data?.reactions && msg) {
        msg.reactions = res.data.reactions;
        messages.value = [...messages.value];
      }
    } catch (err) {
      console.error('Failed to send reaction:', err);
    }
  }

  async function pauseAi(convId: string, reason = 'Nhân viên tạm dừng AI', durationMinutes = 60) {
    try {
      await api.post(`/chatbot/conversations/${convId}/pause`, { reason, durationMinutes });
      const conv = conversations.value.find(c => c.id === convId);
      if (conv) {
        conv.aiPaused = true;
        conv.handoffReason = reason;
        conv.currentState = 'AI_PAUSED';
      }
    } catch (err) {
      console.error('Failed to pause AI:', err);
    }
  }

  async function resumeAi(convId: string) {
    try {
      await api.post(`/chatbot/conversations/${convId}/resume`);
      const conv = conversations.value.find(c => c.id === convId);
      if (conv) {
        conv.aiPaused = false;
        conv.handoffReason = null;
        conv.currentState = 'GREETING';
      }
    } catch (err) {
      console.error('Failed to resume AI:', err);
    }
  }

  async function toggleAi(convId: string, aiActive: boolean) {
    try {
      await api.post(`/chatbot/conversations/${convId}/toggle`, { aiActive });
      const conv = conversations.value.find(c => c.id === convId);
      if (conv) {
        conv.aiActive = aiActive;
        if (!aiActive) {
          conv.aiPaused = false;
        }
      }
    } catch (err) {
      console.error('Failed to toggle AI:', err);
    }
  }

  async function setContextBoundary(
    convId: string,
    options: { startMessageId?: string | null; endMessageId?: string | null; resetDraft?: boolean }
  ) {
    try {
      const res = await api.post(`/chatbot/conversations/${convId}/context-boundary`, options);
      if (res.data?.conversation) {
        const conv = conversations.value.find(c => c.id === convId);
        if (conv) {
          conv.contextStartMsgId = res.data.conversation.contextStartMsgId;
          conv.contextEndMsgId = res.data.conversation.contextEndMsgId;
          conv.contextStartedAt = res.data.conversation.contextStartedAt;
          conv.contextEndedAt = res.data.conversation.contextEndedAt;
          if (res.data.conversation.currentState) {
            conv.currentState = res.data.conversation.currentState;
          }
        }
      }
      return res.data;
    } catch (err) {
      console.error('Failed to set context boundary:', err);
      throw err;
    }
  }

  async function togglePin(convId: string, pinned: boolean) {
    const conv = conversations.value.find(c => c.id === convId);
    if (conv) {
      conv.isPinned = pinned;
      conv.pinnedAt = pinned ? new Date().toISOString() : null;
      conversations.value = sortConversations([...conversations.value]);
    }

    try {
      const res = await api.post(`/conversations/${convId}/pin`, { pinned });
      if (conv && res.data) {
        conv.isPinned = res.data.isPinned;
        conv.pinnedAt = res.data.pinnedAt;
        conversations.value = sortConversations([...conversations.value]);
      }
      return res.data;
    } catch (err) {
      console.error('Failed to update pin status:', err);
      // Revert if error
      if (conv) {
        conv.isPinned = !pinned;
        conv.pinnedAt = null;
        conversations.value = sortConversations([...conversations.value]);
      }
      throw err;
    }
  }

  async function undoMessage(conversationId: string, messageId: string) {
    const res = await api.post(`/conversations/${conversationId}/messages/${messageId}/undo`);
    const idx = messages.value.findIndex(m => m.id === messageId);
    if (idx !== -1) {
      messages.value.splice(idx, 1);
    }
    return res.data;
  }

  async function getFriendStatus(conversationId: string) {
    const res = await api.get('/zalo/friend-status', { params: { conversationId } });
    return res.data;
  }

  async function sendFriendRequest(conversationId: string, msg?: string) {
    const res = await api.post('/zalo/friend-request', { conversationId, msg });
    return res.data;
  }

  async function acceptFriendRequest(conversationId: string) {
    const res = await api.post('/zalo/accept-friend', { conversationId });
    return res.data;
  }

  async function undoFriendRequest(conversationId: string) {
    const res = await api.post('/zalo/undo-friend-request', { conversationId });
    return res.data;
  }

  function destroySocket() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline);
    }
    socket?.disconnect();
    socket = null;
  }

  return {
    conversations,
    selectedConvId,
    selectedConv,
    messages,
    loadingConvs,
    loadingMoreConvs,
    hasMoreConvs,
    loadingMsgs,
    loadingMoreMsgs,
    sendingMsg,
    hasMoreMessages,
    searchQuery,
    accountFilter,
    fetchConversations,
    loadMoreConversations,
    selectConversation,
    fetchMessages,
    loadMoreMessages,
    sendMessage,
    retrySendMessage,
    sendAttachment,
    retrySendAttachment,
    removeOptimisticMessage,
    sendReaction,
    undoMessage,
    getFriendStatus,
    sendFriendRequest,
    acceptFriendRequest,
    undoFriendRequest,
    pauseAi,
    resumeAi,
    toggleAi,
    setContextBoundary,
    togglePin,
    rateLimitWarning,
    initSocket,
    destroySocket,
  };
}

