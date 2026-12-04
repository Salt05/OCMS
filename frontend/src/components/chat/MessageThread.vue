<template>
  <div class="message-thread d-flex flex-column flex-grow-1" style="height: 100%;">
    <!-- Empty state -->
    <div v-if="!conversation" class="d-flex align-center justify-center flex-grow-1">
      <div class="text-center text-grey">
        <v-icon icon="lucide-message-circle" size="96" color="grey-lighten-2" />
        <p class="text-h6 mt-4">Chọn cuộc trò chuyện</p>
      </div>
    </div>

    <template v-else>
      <!-- Zalo Chat Header (Responsive for Desktop & Mobile) -->
      <div v-if="!hideHeader" class="zalo-chat-header d-flex align-center justify-space-between border-b px-2 px-md-3">
        <!-- Left: Back button (Mobile) + Avatar + Title + Subtitle -->
        <div class="d-flex align-center overflow-hidden mr-2 flex-shrink-0" style="max-width: 50%;">
          <v-btn
            v-if="isMobile || readonly"
            icon
            variant="text"
            size="small"
            class="mr-1 flex-shrink-0"
            @click="$emit('back')"
            title="Quay lại danh sách"
          >
            <v-icon size="22">lucide-chevron-left</v-icon>
          </v-btn>

          <v-avatar size="40" class="mr-2 mr-md-3 flex-shrink-0 zalo-header-avatar" :color="isBulkMode ? 'primary' : undefined">
            <template v-if="isBulkMode">
              <v-icon icon="lucide-layers" color="white" size="20" />
            </template>
            <template v-else>
              <v-img v-if="conversation?.contact?.avatarUrl" :src="conversation.contact.avatarUrl">
                <template #error>
                  <v-icon :icon="conversation?.threadType === 'group' ? 'lucide-users' : 'lucide-user'" color="white" size="20" />
                </template>
              </v-img>
              <v-icon v-else-if="conversation?.threadType === 'group'" icon="lucide-users" color="white" size="20" />
              <v-icon v-else icon="lucide-user" color="white" size="20" />
            </template>
          </v-avatar>
          <div class="overflow-hidden d-flex flex-column justify-center mr-2">
            <div class="d-flex align-center gap-1 mb-0.5">
              <span
                class="text-subtitle-1 font-weight-bold text-truncate"
                style="font-size: 15px !important; line-height: 1.2;"
                :title="isBulkMode ? '' : (getContactDisplayName(conversation) + (conversation?.contact?.zaloName && conversation?.contact?.fullName && conversation.contact.zaloName !== conversation.contact.fullName ? ` (Zalo: ${conversation.contact.zaloName})` : ''))"
              >
                {{ isBulkMode ? `Gửi tin nhắn nhanh ${bulkRecipientsCount || 0} người` : getContactDisplayName(conversation) }}
              </span>
              <v-chip v-if="isBulkMode" size="x-small" color="primary" variant="flat" class="font-weight-bold ml-1" style="height: 18px; font-size: 10px;">
                Hàng loạt
              </v-chip>
            </div>
            <div class="text-caption text-grey d-flex align-center gap-1 text-truncate" style="font-size: 11.5px !important; line-height: 1.2;">
              <span v-if="isBulkMode" class="text-primary font-weight-medium">
                {{ bulkRecipientsCount || 0 }} người nhận đang chọn
              </span>
              <span v-else-if="conversation?.threadType === 'group'" class="d-flex align-center text-truncate">
                <v-icon size="12" class="mr-1 flex-shrink-0">lucide-users</v-icon>
                <span>Nhóm Zalo</span>
                <template v-if="conversation?.zaloAccount?.displayName">
                  <span class="mx-1 text-medium-emphasis opacity-60">•</span>
                  <v-icon size="11" color="primary" class="mr-1 flex-shrink-0">lucide-message-circle</v-icon>
                  <span class="text-primary font-weight-medium text-truncate" :title="`Tài khoản Zalo: ${conversation?.zaloAccount?.displayName}`">
                    {{ conversation?.zaloAccount?.displayName }}
                  </span>
                </template>
              </span>
              <span v-else class="d-flex align-center text-truncate">
                <v-icon v-if="conversation?.zaloAccount?.displayName" size="11" color="primary" class="mr-1 flex-shrink-0">lucide-message-circle</v-icon>
                <span :class="{ 'text-primary font-weight-medium': conversation?.zaloAccount?.displayName }">
                  {{ conversation?.zaloAccount?.displayName || 'Đang hoạt động' }}
                </span>
              </span>
            </div>
          </div>
        </div>

        <!-- Middle: Header Tags (Visible on Desktop when tags exist and space permits) -->
        <div
          ref="tagsBarRef"
          v-if="!isBulkMode && !readonly && contactTags.length > 0 && !isMobile"
          class="header-tags-bar d-flex align-center gap-1.5 mx-2 flex-grow-1 flex-nowrap"
          style="min-width: 0;"
          @wheel.passive="handleTagsWheel"
        >
          <v-chip
            v-for="tag in contactTags"
            :key="getTagName(tag)"
            size="small"
            variant="flat"
            class="header-tag-chip font-weight-medium flex-shrink-0 text-caption cursor-pointer"
            :style="getTagStyle(tag)"
            :title="`Thẻ: ${getTagName(tag)}`"
            @click="$emit('toggle-contact-panel')"
          >
            #{{ getTagName(tag) }}
          </v-chip>
        </div>
        <div v-else class="flex-grow-1"></div>

        <!-- Right: Action Icons (Add User, Video, Search, Info Sidebar Toggle) -->
        <div class="d-flex align-center gap-1 gap-md-2 flex-shrink-0">
          <!-- Zalo Friend Status & Action Buttons (Only for 1-1 chats) -->
          <template v-if="!isBulkMode && !readonly && conversation?.threadType === 'user' && !isMobile">
            <!-- 1. Đã là bạn bè -->
            <v-chip
              v-if="friendState?.isFriend"
              size="small"
              color="success"
              variant="tonal"
              class="font-weight-medium px-2"
              style="height: 28px;"
              title="Đã là bạn bè trên Zalo"
            >
              <v-icon start size="14">lucide-user-check</v-icon>
              Bạn bè
            </v-chip>

            <!-- 2. Đã gửi lời mời (Chờ khách đồng ý) -->
            <v-menu v-else-if="friendState?.isRequesting" location="bottom end">
              <template v-slot:activator="{ props: reqMenuProps }">
                <v-chip
                  v-bind="reqMenuProps"
                  size="small"
                  color="warning"
                  variant="tonal"
                  class="font-weight-medium px-2 cursor-pointer"
                  style="height: 28px;"
                  title="Đã gửi lời mời kết bạn"
                >
                  <v-icon start size="14">lucide-clock</v-icon>
                  Đã gửi kết bạn
                  <v-icon end size="12" class="ml-0.5 opacity-70">lucide-chevron-down</v-icon>
                </v-chip>
              </template>
              <v-list density="compact" class="py-1 elevation-4 rounded-lg">
                <v-list-item
                  prepend-icon="lucide-user-x"
                  title="Thu hồi lời mời kết bạn"
                  class="text-error"
                  :disabled="actionFriendLoading"
                  @click="handleUndoFriendRequest"
                />
              </v-list>
            </v-menu>

            <!-- 3. Khách gửi lời mời kết bạn đến mình (Chờ mình đồng ý) -->
            <v-btn
              v-else-if="friendState?.isRequested"
              size="small"
              color="primary"
              variant="flat"
              class="text-none font-weight-bold px-2.5"
              style="height: 28px;"
              :loading="actionFriendLoading"
              @click="handleAcceptFriend"
              title="Chấp nhận lời mời kết bạn từ khách hàng"
            >
              <v-icon start size="14">lucide-user-plus</v-icon>
              Đồng ý kết bạn
            </v-btn>

            <!-- 4. Chưa kết bạn: Nút Kết bạn -->
            <v-btn
              v-else-if="friendState && !friendState.isFriend && !friendState.loading"
              size="small"
              color="primary"
              variant="outlined"
              class="text-none font-weight-bold px-2.5"
              style="height: 28px;"
              @click="openSendFriendDialog"
              title="Gửi lời mời kết bạn Zalo"
            >
              <v-icon start size="14">lucide-user-plus</v-icon>
              Kết bạn
            </v-btn>
          </template>

          <!-- AI Auto Chat Control Badge (Only visible for 'customer' contacts) -->
          <v-menu
            v-if="!isBulkMode && !readonly && conversation?.threadType === 'user' && conversation?.contact?.contactType === 'customer'"
            location="bottom end"
            :close-on-content-click="true"
          >
            <template v-slot:activator="{ props: aiMenuProps }">
              <v-btn
                v-bind="aiMenuProps"
                size="small"
                variant="tonal"
                rounded="md"
                class="text-none font-weight-medium px-1.5 px-md-2"
                :color="conversation?.aiPaused ? 'warning' : (conversation?.aiActive ? 'success' : 'grey')"
                style="height: 28px; text-transform: none !important;"
              >
                <v-icon start size="14" class="mr-0.5 mr-md-1">
                  {{ conversation?.aiPaused ? 'lucide-pause-circle' : (conversation?.aiActive ? 'lucide-bot' : 'lucide-bot-off') }}
                </v-icon>
                <span class="d-none d-sm-inline">{{ conversation?.aiPaused ? 'AI Tạm dừng' : (conversation?.aiActive ? 'AI Đang trực' : 'AI Tắt') }}</span>
                <span class="d-inline d-sm-none">{{ conversation?.aiPaused ? 'Tạm dừng' : (conversation?.aiActive ? 'AI Bật' : 'AI Tắt') }}</span>
                <v-icon end size="12" class="ml-0.5 opacity-70">lucide-chevron-down</v-icon>
              </v-btn>
            </template>
            <v-list density="compact" class="py-1 elevation-4 rounded-lg" min-width="210">
              <v-list-item
                v-if="conversation?.aiPaused"
                prepend-icon="lucide-play"
                title="Bật lại AI Auto Chat"
                @click="$emit('resume-ai', conversation.id)"
              />
              <v-list-item
                v-else-if="conversation?.aiActive"
                prepend-icon="lucide-pause"
                title="Tạm dừng AI (60 phút)"
                @click="$emit('pause-ai', conversation.id)"
              />
              <v-list-item
                v-if="conversation?.aiActive"
                prepend-icon="lucide-power-off"
                title="Tắt AI cuộc trò chuyện"
                @click="$emit('toggle-ai', conversation.id, false)"
              />
              <v-list-item
                v-else
                prepend-icon="lucide-power"
                title="Bật AI cho Khách hàng này"
                @click="$emit('toggle-ai', conversation.id, true)"
              />
              <v-divider class="my-1" />
              <v-list-item
                v-if="conversation?.contextStartMsgId || conversation?.contextEndMsgId"
                prepend-icon="lucide-rotate-cw"
                title="Xóa mốc ngữ cảnh (Tự động)"
                subtitle="Đưa về cơ chế đọc tự động"
                @click="$emit('set-context-boundary', { startMessageId: null, endMessageId: null })"
              />
              <v-list-item
                v-if="messages.length > 0"
                prepend-icon="lucide-sparkles"
                title="Bắt đầu phiên AI từ tin nhắn mới nhất"
                subtitle="Ghim mốc tại tin cuối & làm mới giỏ hàng"
                @click="$emit('set-context-boundary', { startMessageId: messages[messages.length - 1].id, resetDraft: true })"
              />
            </v-list>
          </v-menu>

          <button
            v-if="!isBulkMode && !readonly && conversation"
            type="button"
            class="zalo-header-btn"
            :class="{ 'is-active': conversation.isPinned }"
            :title="conversation.isPinned ? 'Bỏ ghim cuộc trò chuyện' : 'Ghim cuộc trò chuyện lên đầu'"
            @click="$emit('toggle-pin', { conversationId: conversation.id, pinned: !conversation.isPinned })"
          >
            <v-icon size="18" :color="conversation.isPinned ? 'amber-darken-2' : undefined">
              {{ conversation.isPinned ? 'lucide-pin-off' : 'lucide-pin' }}
            </v-icon>
          </button>

          <!-- Open full chat page button & Close button in readonly preview mode -->
          <template v-if="readonly">
            <v-btn
              v-if="conversation"
              variant="tonal"
              size="small"
              color="primary"
              class="text-none font-weight-medium rounded-lg px-2.5 mr-1"
              prepend-icon="lucide-external-link"
              :to="{ path: '/chat', query: { id: conversation.id } }"
              title="Mở toàn màn hình trang Chat để nhắn tin"
            >
              Mở trang Chat
            </v-btn>
            <v-btn
              icon
              variant="text"
              size="small"
              class="ml-1"
              @click="$emit('back')"
              title="Đóng xem tin nhắn"
            >
              <v-icon size="20">lucide-x</v-icon>
            </v-btn>
          </template>

          <button
            v-if="!readonly"
            type="button"
            class="zalo-header-btn"
            :class="{ 'is-active': showContactPanel }"
            @click="$emit('toggle-contact-panel')"
            :title="isBulkMode ? 'Danh sách người nhận hàng loạt' : 'Thông tin hội thoại'"
          >
            <v-icon size="19">lucide-panel-right</v-icon>
          </button>
        </div>
      </div>

      <!-- Messages -->
      <div ref="messagesContainer" class="flex-grow-1 overflow-y-auto pa-3 chat-messages-area position-relative" @scroll="onScroll">
        <!-- Centered loading spinner when loading conversation messages -->
        <div v-if="loading && messages.length === 0" class="d-flex flex-column align-center justify-center h-100 py-12" style="min-height: 260px;">
          <v-progress-circular indeterminate size="42" width="3" color="primary" />
          <span class="text-caption text-medium-emphasis mt-3 font-weight-medium">Đang tải cuộc trò chuyện...</span>
        </div>

        <!-- Bulk empty state when no messages in session yet -->
        <div v-else-if="isBulkMode && messages.length === 0" class="d-flex flex-column align-center justify-center h-100 py-12 text-center" style="min-height: 320px;">
          <v-avatar size="64" color="primary" variant="tonal" class="mb-3">
            <v-icon icon="lucide-send" size="32" color="primary" />
          </v-avatar>
          <div class="text-subtitle-1 font-weight-bold text-high-emphasis">Chưa có tin nhắn nào trong phiên</div>
          <div class="text-caption text-grey mt-1" style="max-width: 380px; line-height: 1.5;">
            Soạn tin nhắn ở thanh nhập liệu bên dưới (lưu trong OCMS). Sau đó bạn có thể rê chuột vào từng tin nhắn và bấm "Gửi" để phát tán tuần tự cho khách hàng.
          </div>
        </div>

        <div v-if="loadingMore" class="text-center py-2">
          <v-progress-circular indeterminate size="20" width="2" color="primary" />
          <span class="text-caption text-grey ml-2">Đang tải tin cũ hơn...</span>
        </div>
        <v-progress-linear v-if="loading && messages.length > 0" indeterminate color="primary" class="mb-2" />
        <template v-for="(msg, idx) in visibleMessages" :key="msg.id">
          <!-- Zalo-style Date / Time Divider -->
          <div
            v-if="shouldShowMessageDivider(idx)"
            class="w-100 d-flex justify-center my-3 message-date-divider-wrapper"
          >
            <div class="message-date-divider-pill">
              {{ formatChatDividerTime(msg.sentAt) }}
            </div>
          </div>

          <!-- AI Context Start Marker Divider -->
          <div
            v-if="isContextStart(msg)"
            class="w-100 d-flex justify-center my-3 ai-context-boundary-divider ai-context-start"
          >
            <div class="ai-context-pill ai-context-start-pill elevation-2 d-flex align-center gap-2 px-3 py-1.5 rounded-pill">
              <v-icon size="15" color="white">lucide-sparkles</v-icon>
              <span class="ai-context-pill-title">Bắt đầu ngữ cảnh AI</span>
              <span class="ai-context-pill-sub d-none d-sm-inline">(AI ghi nhớ từ tin nhắn này)</span>
              <button
                type="button"
                class="ai-context-close-btn ml-1.5"
                title="Xóa mốc bắt đầu"
                @click.stop="$emit('set-context-boundary', { startMessageId: null })"
              >
                <v-icon size="13" color="white">lucide-x</v-icon>
              </button>
            </div>
          </div>

          <div
            :id="`chat-msg-${msg.id}`"
            class="mb-3 d-flex message-row-wrapper align-center"
            :class="[
              isBulkMode ? 'justify-space-between w-100' : (msg.senderType === 'self' ? 'justify-end' : 'justify-start'),
              highlightedMsgId === msg.id ? 'quote-highlight-flash' : ''
            ]"
          >
            <!-- Bulk message action group (anchored to the far left) -->
            <div
              v-if="isBulkMode"
              class="bulk-msg-action-group mr-3 flex-shrink-0 d-flex align-center gap-2"
              :class="{
                'is-ticked': selectedBulkMsgIds.includes(msg.id),
                'is-last-ticked': isLastSelectedBulkMsg(msg.id),
                'has-any-selection': selectedBulkMsgIds.length > 0
              }"
            >
              <!-- 1. Select checkbox button -->
              <button
                type="button"
                class="bulk-select-box-btn d-flex align-center justify-center"
                :class="{ 'is-checked': selectedBulkMsgIds.includes(msg.id) }"
                @click.stop="toggleSelectBulkMsg(msg.id)"
                :title="selectedBulkMsgIds.includes(msg.id) ? 'Bỏ chọn' : 'Chọn tin nhắn'"
              >
                <v-icon v-if="selectedBulkMsgIds.includes(msg.id)" size="13" color="white">lucide-check</v-icon>
              </button>

              <!-- 2. Delete button -->
              <button
                type="button"
                class="bulk-draft-delete-btn d-flex align-center justify-center"
                @click.stop="handleDeleteBulkMessage(msg.id)"
                title="Xóa tin nhắn này"
              >
                <v-icon size="15" color="#ef4444">lucide-trash-2</v-icon>
              </button>

              <!-- 3. Black Send Button: if no messages selected -> show on this message; if 1+ selected -> ONLY on last selected message -->
              <button
                v-if="selectedBulkMsgIds.length === 0 || isLastSelectedBulkMsg(msg.id)"
                type="button"
                class="bulk-black-send-btn d-flex align-center gap-1.5 elevation-2"
                :disabled="!bulkRecipientsCount || bulkRecipientsCount === 0 || isMsgSending(msg.id)"
                @click.stop="handleTriggerSend(msg.id)"
                :title="selectedBulkMsgIds.length > 0 ? `Gửi ${selectedBulkMsgIds.length} tin nhắn đã chọn` : 'Gửi tin nhắn này cho tất cả người nhận'"
              >
                <v-progress-circular v-if="isMsgSending(msg.id)" indeterminate size="12" width="2" color="white" />
                <v-icon v-else size="13" color="white">lucide-send</v-icon>
                <span class="bulk-black-send-label">
                  {{ selectedBulkMsgIds.length > 1 && isLastSelectedBulkMsg(msg.id) ? `Gửi (${selectedBulkMsgIds.length})` : 'Gửi' }}
                </span>
              </button>
            </div>

            <div class="message-container position-relative" :class="isBulkMode ? 'ml-auto' : ''" style="max-width: 70%; min-width: 0;">
              <!-- Floating Reaction Bar on hover (Hidden completely in bulk mode) -->
              <div v-if="!isBulkMode && !readonly" class="message-action-bar" :class="msg.senderType === 'self' ? 'message-action-bar-self' : 'message-action-bar-contact'">
                <div class="floating-reaction-bar elevation-2">
                  <button
                    v-for="r in quickReactions"
                    :key="r.icon"
                    class="reaction-btn"
                    :class="{ 'active-reaction': getUserReaction(msg)?.icon === r.icon }"
                    :title="r.label"
                    @click.stop="onToggleReaction(msg, r.icon)"
                  >
                    <span class="reaction-emoji">{{ r.emoji }}</span>
                  </button>

                  <!-- Plus button for extra emojis -->
                  <v-menu location="top center" :close-on-content-click="true">
                    <template v-slot:activator="{ props: menuProps }">
                      <button class="reaction-btn reaction-btn-more" v-bind="menuProps" title="Thêm biểu tượng">
                        <v-icon size="16">lucide-plus</v-icon>
                      </button>
                    </template>
                    <v-card width="300" class="pa-2 emoji-picker-popover rounded-lg">
                      <div class="d-flex flex-wrap" style="max-height: 220px; overflow-y: auto;">
                        <div
                          v-for="extra in extraReactionEmojis"
                          :key="extra.icon"
                          class="pa-1 text-center cursor-pointer emoji-item-mini"
                          :title="extra.label"
                          @click="onToggleReaction(msg, extra.icon)"
                        >
                          {{ extra.emoji }}
                        </div>
                      </div>
                    </v-card>
                  </v-menu>

                  <!-- Remove reaction button if already reacted -->
                  <button
                    v-if="getUserReaction(msg)"
                    class="reaction-btn reaction-btn-remove"
                    title="Gỡ cảm xúc"
                    @click.stop="onToggleReaction(msg, '')"
                  >
                    <v-icon size="16" color="grey-darken-1">lucide-heart-off</v-icon>
                  </button>


                  <!-- AI Context Marker Button -->
                  <div class="reaction-separator mx-1 align-self-center" style="width: 1px; height: 16px; background-color: rgba(0,0,0,0.12);"></div>
                  <v-menu location="top center" :close-on-content-click="true">
                    <template v-slot:activator="{ props: ctxMenuProps }">
                      <button
                        class="reaction-btn"
                        v-bind="ctxMenuProps"
                        :class="{ 'active-context-marker text-primary font-weight-bold': isContextStart(msg) || isContextEnd(msg) }"
                        title="Ngữ cảnh AI"
                      >
                        <v-icon size="15" :color="isContextStart(msg) ? 'primary' : 'grey-darken-2'">lucide-sparkles</v-icon>
                      </button>
                    </template>
                    <v-list density="compact" class="py-1 elevation-4 rounded-lg" min-width="240">
                      <v-list-item
                        prepend-icon="lucide-play"
                        title="Đặt làm BẮT ĐẦU ngữ cảnh AI"
                        subtitle="AI chỉ đọc từ tin nhắn này trở đi"
                        @click="$emit('set-context-boundary', { startMessageId: msg.id })"
                      />
                      <v-list-item
                        prepend-icon="lucide-rotate-ccw"
                        title="Bắt đầu phiên AI mới từ đây"
                        subtitle="Ghim mốc & làm mới giỏ hàng"
                        @click="$emit('set-context-boundary', { startMessageId: msg.id, resetDraft: true })"
                      />
                      <v-list-item
                        prepend-icon="lucide-flag"
                        title="Đặt làm KẾT THÚC ngữ cảnh AI"
                        subtitle="Chặn AI không đọc sau tin nhắn này"
                        @click="$emit('set-context-boundary', { endMessageId: msg.id })"
                      />
                      <v-divider v-if="isContextStart(msg) || isContextEnd(msg)" class="my-1" />
                      <v-list-item
                        v-if="isContextStart(msg)"
                        prepend-icon="lucide-trash-2"
                        title="Xóa mốc Bắt đầu"
                        class="text-error"
                        @click="$emit('set-context-boundary', { startMessageId: null })"
                      />
                      <v-list-item
                        v-if="isContextEnd(msg)"
                        prepend-icon="lucide-trash-2"
                        title="Xóa mốc Kết thúc"
                        class="text-error"
                        @click="$emit('set-context-boundary', { endMessageId: null })"
                      />
                    </v-list>
                  </v-menu>

                  <!-- Bulk Send button inside floating action bar -->
                  <template v-if="isBulkMode">
                    <div class="reaction-separator mx-1 align-self-center" style="width: 1px; height: 16px; background-color: rgba(0,0,0,0.12);"></div>
                    <button
                      type="button"
                      class="bulk-send-pill-btn d-flex align-center gap-1 px-2.5 py-1 rounded-pill"
                      :disabled="!bulkRecipientsCount || bulkRecipientsCount === 0 || (msg as any).sendStats?.status === 'sending'"
                      @click.stop="$emit('send-bulk', msg)"
                      title="Gửi tin nhắn này"
                    >
                      <v-progress-circular v-if="(msg as any).sendStats?.status === 'sending'" indeterminate size="12" width="2" color="primary" />
                      <v-icon v-else size="14" color="primary">lucide-send</v-icon>
                      <span class="text-caption font-weight-bold text-primary">Gửi</span>
                    </button>
                  </template>

                  <!-- ⋯ More options button -->
                  <template v-if="!isBulkMode">
                    <div class="reaction-separator mx-1 align-self-center" style="width: 1px; height: 16px; background-color: rgba(0,0,0,0.12);"></div>
                    <v-menu
                      :location="msg.senderType === 'self' ? 'top end' : 'top start'"
                      :close-on-content-click="true"
                      transition="scale-transition"
                    >
                      <template v-slot:activator="{ props: moreMenuProps }">
                        <button
                          class="reaction-btn reaction-btn-more-options"
                          v-bind="moreMenuProps"
                          title="Tùy chọn thêm"
                        >
                          <v-icon size="16" color="grey-darken-2">lucide-ellipsis</v-icon>
                        </button>
                      </template>

                      <v-card
                        class="msg-more-menu elevation-6 rounded-xl overflow-hidden"
                        min-width="210"
                      >
                        <!-- Sender badge -->
                        <div
                          v-if="msg.senderType === 'self'"
                          class="msg-sender-badge d-flex align-center gap-2 px-3 py-2"
                        >
                          <v-avatar size="24" :color="getSenderBadge(msg).color" class="flex-shrink-0">
                            <v-icon size="13" color="white">{{ getSenderBadge(msg).icon }}</v-icon>
                          </v-avatar>
                          <div class="d-flex flex-column" style="min-width: 0; line-height: 1.2;">
                            <span class="text-caption font-weight-bold text-truncate" :class="`text-${getSenderBadge(msg).color}`" style="font-size: 12px;">
                              {{ getSenderBadge(msg).name }}
                            </span>
                            <span class="text-grey-darken-1" style="font-size: 10px; opacity: 0.85;">
                              {{ getSenderBadge(msg).source }}
                            </span>
                          </div>
                        </div>
                        <v-divider v-if="msg.senderType === 'self'" />

                        <v-list density="compact" class="py-1" bg-color="transparent">
                          <!-- Trả lời -->
                          <v-list-item
                            :id="`msg-reply-${msg.id}`"
                            prepend-icon="lucide-reply"
                            title="Trả lời"
                            class="msg-action-item"
                            @click.stop="replyingToMessage = msg"
                          />

                          <!-- Thu hồi (chỉ tin nhắn self chưa bị thu hồi) -->
                          <v-list-item
                            v-if="msg.senderType === 'self' && !msg.isDeleted"
                            :id="`msg-recall-${msg.id}`"
                            prepend-icon="lucide-undo-2"
                            title="Thu hồi tin nhắn"
                            class="msg-action-item text-warning"
                            @click.stop="openUndoConfirm(msg)"
                          />

                          <!-- Tải về tài liệu / tệp đính kèm nếu có -->
                          <v-list-item
                            v-if="getFileInfo(msg)?.href"
                            :id="`msg-download-${msg.id}`"
                            prepend-icon="lucide-download"
                            title="Tải về tệp tin"
                            class="msg-action-item text-primary"
                            @click.stop="downloadFile(getFileInfo(msg)!.href, getFileInfo(msg)!.name)"
                          />
                          <!-- Tải về hình ảnh nếu có -->
                          <v-list-item
                            v-else-if="getImageUrl(msg)"
                            :id="`msg-download-img-${msg.id}`"
                            prepend-icon="lucide-download"
                            title="Tải về hình ảnh"
                            class="msg-action-item text-primary"
                            @click.stop="downloadFile(getImageUrl(msg)!, 'image.jpg')"
                          />
                        </v-list>
                      </v-card>
                    </v-menu>
                  </template>
                </div>
              </div>

            <div v-if="(conversation.threadType === 'group' && msg.senderType !== 'self') || (msg.isNote && msg.senderName)" class="text-caption mb-1 sender-name-label font-weight-medium">
              {{ msg.senderName || 'Unknown' }}
            </div>
            <div
              class="message-bubble position-relative elevation-0"
              :class="[
                isTransparentBubble(msg) ? 'bubble-transparent' : (
                  msg.isNote ? 'note-message-bubble' : (
                    msg.senderType === 'self' ? 'bubble-outbound' : 'bubble-inbound'
                  )
                ),
                getImageCaption(msg) ? 'bubble-with-image-caption' : '',
                msg.status === 'failed' ? 'bubble-failed-border' : '',
                msg.isDeleted ? 'bubble-revoked' : ''
              ]"
              style="word-wrap: break-word;">
              <!-- Revoked Notice Banner (OCMS Anti-Delete Audit: Vẫn hiển thị nội dung gốc trên OCMS) -->
              <div
                v-if="msg.isDeleted"
                class="revoked-notice-banner d-inline-flex align-center gap-1.5 px-2 py-0.5 mb-1.5 rounded font-weight-bold"
                :class="msg.senderType === 'self' ? 'revoked-banner-self' : 'revoked-banner-contact'"
              >
                <v-icon size="12">lucide-undo-2</v-icon>
                <span>{{ msg.senderType === 'self' ? 'Bạn đã thu hồi tin nhắn trên Zalo' : 'Khách đã thu hồi tin nhắn trên Zalo' }}</span>
              </div>

              <!-- Quote Block -->
              <div
                v-if="getQuotedMessage(msg)"
                class="quoted-message-box pa-2 mb-2 rounded text-caption border-l-2 d-flex align-center gap-2"
                :class="{ 'cursor-pointer': hasQuotedTarget(msg) }"
                @click.stop="scrollToQuotedMessage(msg)"
              >
                <img
                  v-if="getQuotedMessage(msg)?.imageUrl && !failedQuoteImages[msg.id]"
                  :src="getQuotedMessage(msg)!.imageUrl!"
                  alt="Hình ảnh"
                  class="quoted-message-thumb rounded flex-shrink-0"
                  loading="lazy"
                  @error="failedQuoteImages[msg.id] = true"
                />
                <div class="min-w-0 flex-grow-1">
                  <div class="font-weight-bold text-caption text-truncate text-warning">
                    {{ getQuotedMessage(msg)?.senderName || 'Khách hàng' }}
                  </div>
                  <div class="text-truncate text-grey-darken-2" style="font-size: 0.75rem;">
                    {{ getQuotedMessage(msg)?.content }}
                  </div>
                </div>
              </div>

              <!-- Image -->
              <div v-if="getImageUrl(msg)" class="chat-image-container">
                <div v-if="failedImages[msg.id]" class="chat-image-error-box pa-3 rounded-lg d-flex align-center gap-2">
                  <v-icon size="20" color="grey">lucide-image-off</v-icon>
                  <div class="text-caption text-grey-darken-1">
                    <div class="font-weight-medium" style="font-size: 12px; line-height: 1.3;">Không tải được ảnh</div>
                    <div style="font-size: 11px; opacity: 0.8; line-height: 1.2;">Ảnh không có sẵn trên Zalo, Máy chủ hoặc NAS</div>
                  </div>
                </div>
                <div v-else class="chat-image-wrapper position-relative">
                  <!-- Đang tải ảnh placeholder -->
                  <div v-if="imageLoading[msg.id] !== false" class="chat-image-loading-placeholder d-flex align-center justify-center">
                    <v-progress-circular indeterminate size="22" width="2" color="primary" class="mr-2" />
                    <span class="text-caption font-weight-medium text-grey-darken-1">Đang tải ảnh...</span>
                  </div>
                  <img
                    :src="getImageUrl(msg)!"
                    alt="Hình ảnh"
                    class="chat-image"
                    :class="{'chat-image-with-caption': !!getImageCaption(msg), 'image-is-loading': imageLoading[msg.id] !== false}"
                    loading="lazy"
                    @load="onMessageImageLoad(msg)"
                    @error="onMessageImageError(msg, $event)"
                    @click="openMessageImage(msg)"
                  />
                  <!-- Optimistic uploading overlay for images -->
                  <div v-if="msg.status === 'sending'" class="chat-image-uploading-overlay d-flex align-center justify-center">
                    <v-progress-circular indeterminate size="28" width="3" color="white" />
                  </div>
                </div>
                <div v-if="getImageCaption(msg)" class="message-text-content image-caption-text" v-html="parseDisplayContentHtml(getImageCaption(msg))"></div>
              </div>
              <!-- Video (rendered with video player) -->
              <div v-else-if="isVideoMessage(msg)" class="video-message">
                <video v-if="getVideoUrl(msg)" :src="getVideoUrl(msg)!" controls preload="metadata" class="chat-video" playsinline />
                <div v-else class="d-flex align-center pa-2">
                  <v-icon size="20" class="mr-2" color="info">lucide-video</v-icon>
                  <span>🎥 Video</span>
                </div>
              </div>
              <!-- Call Event (Cuộc gọi thoại / Video / Cuộc gọi nhỡ) -->
              <div v-else-if="!isVideoMessage(msg) && isCallMessage(msg)" class="call-event-card">
                <div class="d-flex align-center">
                  <div
                    class="call-icon-circle d-flex align-center justify-center flex-shrink-0 mr-3"
                    :style="{ background: getCallInfo(msg).iconBg }"
                  >
                    <v-icon :color="getCallInfo(msg).iconColor" size="20">{{ getCallInfo(msg).icon }}</v-icon>
                  </div>
                  <div class="call-info flex-grow-1 min-w-0 pr-2">
                    <div class="d-flex align-center gap-2">
                      <span class="call-title font-weight-bold text-body-2" :style="{ color: getCallInfo(msg).iconColor }">
                        {{ getCallInfo(msg).title }}
                      </span>
                      <span
                        v-if="getCallInfo(msg).status === 'connected' && getCallInfo(msg).formattedDuration"
                        class="call-duration-badge"
                      >
                        {{ getCallInfo(msg).formattedDuration }}
                      </span>
                    </div>
                    <div class="call-subtitle text-caption text-grey-darken-1 mt-0.5">
                      {{ getCallInfo(msg).subtitle }}
                    </div>
                  </div>
                </div>
              </div>

              <!-- File/PDF/Document Card with Rich UI & 3-Tier Storage Badge -->
              <div
                v-else-if="getFileInfo(msg) && !isLinkMessage(msg)"
                class="file-card-modern"
                :class="{ 'file-card-clickable': !!getFileInfo(msg)!.href }"
                @click="getFileInfo(msg)!.href && downloadFile(getFileInfo(msg)!.href, getFileInfo(msg)!.name)"
                :title="getFileInfo(msg)!.href ? 'Bấm để tải về: ' + getFileInfo(msg)!.name : ''"
              >
                <!-- File Logo / Icon Box with Format Badge -->
                <div
                  class="file-icon-box flex-shrink-0"
                  :style="{
                    backgroundColor: getFileTheme(getFileInfo(msg)!.name, getFileInfo(msg)!.ext).bg,
                    color: getFileTheme(getFileInfo(msg)!.name, getFileInfo(msg)!.ext).color,
                  }"
                >
                  <v-icon size="22">{{ getFileTheme(getFileInfo(msg)!.name, getFileInfo(msg)!.ext).icon }}</v-icon>
                  <span
                    class="file-badge-ext"
                    :style="{
                      backgroundColor: getFileTheme(getFileInfo(msg)!.name, getFileInfo(msg)!.ext).badgeBg,
                      color: getFileTheme(getFileInfo(msg)!.name, getFileInfo(msg)!.ext).badgeColor,
                    }"
                  >
                    {{ getFileBadgeText(getFileInfo(msg)!.name, getFileInfo(msg)!.ext) }}
                  </span>
                </div>

                <!-- File Info (Name + Size) -->
                <div class="file-details-box flex-grow-1 min-w-0 pr-2">
                  <div class="file-name-text text-truncate font-weight-medium" :title="getFileInfo(msg)!.name">
                    {{ truncateFileName(getFileInfo(msg)!.name, 28) }}
                  </div>
                  <div class="file-meta-sub d-flex align-center gap-1.5 mt-0.5">
                    <span class="file-size-badge">{{ getFileInfo(msg)!.size }}</span>
                  </div>
                </div>

                <!-- Download Action Button -->
                <v-btn
                  v-if="getFileInfo(msg)!.href"
                  icon="lucide-download"
                  size="small"
                  variant="flat"
                  class="file-download-btn flex-shrink-0"
                  title="Tải tập tin về máy"
                  @click.stop="downloadFile(getFileInfo(msg)!.href, getFileInfo(msg)!.name)"
                />
              </div>

              <!-- Sticker/Voice/GIF -->
              <div v-else-if="msg.contentType === 'sticker'" class="d-flex align-center">
                <v-img :src="getStickerUrl(msg) || ''" alt="Sticker" width="120" height="120" contain />
              </div>
              <div v-else-if="msg.contentType === 'voice'">🎤 Tin nhắn thoại</div>
              <div v-else-if="msg.contentType === 'gif'">
                <div v-if="failedImages[msg.id]" class="chat-image-error-box pa-3 rounded-lg d-flex align-center gap-2">
                  <v-icon size="20" color="grey">lucide-image-off</v-icon>
                  <div class="text-caption text-grey-darken-1">
                    <div class="font-weight-medium" style="font-size: 12px; line-height: 1.3;">GIF không khả dụng</div>
                    <div style="font-size: 11px; opacity: 0.8; line-height: 1.2;">Liên kết ảnh đã hết hạn</div>
                  </div>
                </div>
                <img
                  v-else
                  :src="getParsedContent(msg)?.href"
                  alt="GIF"
                  style="max-width: 200px; border-radius: 8px; cursor: pointer;"
                  @error="onMessageImageError(msg, $event)"
                  @click="openMessageImage(msg)"
                />
              </div>
              <!-- Web link / Link Card -->
              <div
                v-else-if="isLinkMessage(msg)"
                class="link-card-bubble"
                @click.stop
              >
                <div v-if="getParsedContent(msg)?.title && getParsedContent(msg).title !== getLinkUrl(msg)" class="link-card-title font-weight-bold text-body-2 mb-1">
                  {{ getParsedContent(msg).title }}
                </div>
                <div v-if="getParsedContent(msg)?.description" class="link-card-desc text-caption text-grey-darken-1 mb-1.5">
                  {{ getParsedContent(msg).description }}
                </div>
                <a
                  :href="getLinkUrl(msg)!"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="message-link"
                >
                  <v-icon size="14" class="inline-link-icon mr-1" color="primary">lucide-globe</v-icon><span class="link-url-text">{{ getLinkUrl(msg) }}</span><v-icon size="12" class="inline-link-icon ml-1 text-grey">lucide-external-link</v-icon>
                </a>
              </div>
              <!-- Reminder/Calendar -->
              <div v-else-if="isReminderMessage(msg)" class="reminder-card">
                <div class="d-flex align-center mb-1">
                  <v-icon size="16" color="warning" class="mr-1">lucide-calendar-clock</v-icon>
                  <span class="text-caption font-weight-medium text-graphite">Nhắc hẹn</span>
                </div>
                <div class="text-body-2">{{ getReminderTitle(msg) }}</div>
                <div v-if="getReminderTime(msg)" class="text-caption mt-1" style="opacity: 0.7;">
                  <v-icon size="12" class="mr-1">lucide-clock</v-icon>{{ getReminderTime(msg) }}
                </div>
                <v-btn size="x-small" variant="tonal" color="warning" class="mt-2" prepend-icon="lucide-calendar-sync" @click="syncAppointment(msg)">
                  Đồng bộ lịch
                </v-btn>
              </div>
              <!-- Bank Card (Thẻ tài khoản ngân hàng / VietQR) -->
              <div v-else-if="isBankCardMessage(msg)" class="zalo-bank-card-bubble">
                <div 
                  class="bank-card-surface" 
                  :style="getBankCardSurfaceStyle(msg)"
                >
                  <!-- Header: Bank Logo + Bank Name -->
                  <div class="bank-card-header d-flex align-center justify-space-between mb-3">
                    <div class="d-flex align-center gap-2">
                      <img 
                        v-if="getBankCardData(msg)?.logoUrl" 
                        :src="getBankCardData(msg)!.logoUrl" 
                        alt="Bank Logo" 
                        class="bank-card-logo"
                      />
                      <v-icon v-else color="white" size="20">lucide-credit-card</v-icon>
                      <div class="bank-card-name text-body-2 font-weight-bold text-white">
                        {{ getBankCardData(msg)?.bankName || 'Tài khoản ngân hàng' }}
                      </div>
                    </div>
                    <v-chip size="x-small" color="white" variant="tonal" class="text-caption font-weight-bold px-1.5" style="height: 18px;">
                      VietQR
                    </v-chip>
                  </div>

                  <!-- Body: Account Info & QR -->
                  <div class="bank-card-body d-flex align-center justify-space-between gap-3">
                    <div class="bank-card-account-info flex-grow-1 min-w-0">
                      <div class="text-caption font-weight-medium text-uppercase text-white" style="letter-spacing: 0.5px; opacity: 0.8; font-size: 11px;">
                        Số tài khoản
                      </div>
                      <div class="bank-card-number text-h6 font-weight-bold text-white my-1 font-mono d-flex align-center gap-2">
                        <span>{{ formatBankNumber(getBankCardData(msg)?.bankNum) || (getBankCardData(msg)?.loading ? 'Đang tải...' : 'Chưa có STK') }}</span>
                        <v-btn
                          v-if="getBankCardData(msg)?.bankNum"
                          icon
                          size="x-small"
                          variant="text"
                          color="white"
                          class="bank-copy-btn"
                          :title="copiedBankNum === getBankCardData(msg)?.bankNum ? 'Đã chép!' : 'Sao chép số tài khoản'"
                          @click.stop="copyBankNumber(getBankCardData(msg)!.bankNum)"
                        >
                          <v-icon size="14">{{ copiedBankNum === getBankCardData(msg)?.bankNum ? 'lucide-check' : 'lucide-copy' }}</v-icon>
                        </v-btn>
                      </div>
                      <div class="text-caption text-white text-truncate" style="opacity: 0.85; font-size: 11.5px;">
                        Quét để chuyển khoản nhanh
                      </div>
                    </div>

                    <!-- QR Code Thumbnail -->
                    <div 
                      v-if="getBankCardData(msg)?.qrUrl" 
                      class="bank-card-qr-box flex-shrink-0 cursor-pointer"
                      title="Bấm để phóng to mã QR"
                      @click.stop="openSingleImagePreview(getBankCardData(msg)!.qrUrl!, 'Mã QR - ' + (getBankCardData(msg)?.bankName || 'Chuyển khoản'))"
                    >
                      <img 
                        :src="getBankCardData(msg)!.qrUrl" 
                        alt="QR Code" 
                        class="bank-card-qr-img"
                      />
                    </div>
                  </div>

                  <!-- Footer action buttons -->
                  <div class="bank-card-actions mt-3 pt-2 d-flex align-center gap-2" style="border-top: 1px solid rgba(255,255,255,0.2) !important;">
                    <v-btn
                      v-if="getBankCardData(msg)?.bankNum"
                      size="x-small"
                      variant="elevated"
                      color="white"
                      class="text-none font-weight-bold text-primary flex-grow-1 elevation-1"
                      style="height: 28px; border-radius: 6px; font-size: 12px;"
                      @click.stop="copyBankNumber(getBankCardData(msg)!.bankNum)"
                    >
                      <v-icon size="13" class="mr-1">{{ copiedBankNum === getBankCardData(msg)?.bankNum ? 'lucide-check' : 'lucide-copy' }}</v-icon>
                      {{ copiedBankNum === getBankCardData(msg)?.bankNum ? 'Đã chép STK' : 'Sao chép STK' }}
                    </v-btn>
                    <v-btn
                      v-if="getBankCardData(msg)?.qrUrl"
                      size="x-small"
                      variant="tonal"
                      color="white"
                      class="text-none font-weight-bold flex-grow-1"
                      style="height: 28px; border-radius: 6px; background: rgba(255,255,255,0.25); font-size: 12px;"
                      @click.stop="openSingleImagePreview(getBankCardData(msg)!.qrUrl!, 'Mã QR - ' + (getBankCardData(msg)?.bankName || 'Chuyển khoản'))"
                    >
                      <v-icon size="13" class="mr-1">lucide-maximize-2</v-icon>
                      Xem mã QR
                    </v-btn>
                  </div>
                </div>
              </div>
              <!-- Contact Card (Danh thiếp Zalo / Chia sẻ liên hệ) -->
              <div v-else-if="isContactCardMessage(msg)" class="zalo-contact-card-bubble">
                <div class="contact-card-surface">
                  <!-- Header: Contact Icon + Title + Badge -->
                  <div class="contact-card-header d-flex align-center justify-space-between mb-3">
                    <div class="d-flex align-center gap-2">
                      <div class="contact-card-icon-wrap d-flex align-center justify-center">
                        <v-icon color="primary" size="18">lucide-contact</v-icon>
                      </div>
                      <div>
                        <div class="contact-card-label text-caption font-weight-bold text-grey-darken-2">
                          Danh thiếp Zalo
                        </div>
                      </div>
                    </div>
                    <v-chip size="x-small" color="primary" variant="flat" class="text-caption font-weight-bold px-2" style="height: 20px; font-size: 11px;">
                      Liên hệ
                    </v-chip>
                  </div>

                  <!-- Body: Avatar + Name + Phone & QR Thumbnail -->
                  <div class="contact-card-body d-flex align-center gap-3">
                    <!-- Contact Avatar -->
                    <v-avatar size="52" class="contact-card-avatar flex-shrink-0" rounded="lg">
                      <v-img
                        v-if="getContactCardData(msg)?.avatarUrl && !failedContactAvatar[msg.id]"
                        :src="getContactCardData(msg)!.avatarUrl"
                        alt="Avatar"
                        cover
                        @error="failedContactAvatar[msg.id] = true"
                      >
                        <template #placeholder>
                          <div class="d-flex align-center justify-center fill-height bg-grey-lighten-3">
                            <v-icon size="24" color="grey">lucide-user</v-icon>
                          </div>
                        </template>
                      </v-img>
                      <div v-else class="d-flex align-center justify-center fill-height w-100 bg-blue-grey-lighten-5">
                        <v-icon size="28" color="primary">lucide-user</v-icon>
                      </div>
                    </v-avatar>

                    <!-- Contact Details (Name + Phone) -->
                    <div class="contact-card-info flex-grow-1 min-w-0">
                      <!-- Contact Name -->
                      <div class="contact-card-name text-subtitle-2 font-weight-bold text-high-emphasis text-truncate mb-0.5" :title="getContactCardData(msg)?.name">
                        {{ getContactCardData(msg)?.name || 'Danh thiếp Zalo' }}
                      </div>

                      <!-- Sub-caption / Note if any -->
                      <div
                        v-if="getContactCardData(msg)?.caption && getContactCardData(msg)?.caption !== getContactCardData(msg)?.name && getContactCardData(msg)?.caption !== getContactCardData(msg)?.phone"
                        class="text-caption text-grey text-truncate mb-1"
                        style="font-size: 11px;"
                      >
                        {{ getContactCardData(msg)!.caption }}
                      </div>

                      <!-- Phone Number Section -->
                      <div class="contact-card-phone-wrap">
                        <div class="text-caption text-grey-darken-1" style="font-size: 11px;">
                          Số điện thoại
                        </div>
                        <div v-if="getContactCardData(msg)?.phone" class="contact-card-phone text-body-1 font-weight-bold text-primary font-mono d-flex align-center gap-1.5">
                          <v-icon size="15" color="primary">lucide-phone</v-icon>
                          <span>{{ getContactCardData(msg)?.phone }}</span>
                          <v-btn
                            icon
                            size="x-small"
                            variant="text"
                            color="primary"
                            class="contact-copy-btn"
                            :title="copiedPhone === getContactCardData(msg)?.phone ? 'Đã chép!' : 'Sao chép số điện thoại'"
                            @click.stop="copyPhoneNumber(getContactCardData(msg)!.phone)"
                          >
                            <v-icon size="14">{{ copiedPhone === getContactCardData(msg)?.phone ? 'lucide-check' : 'lucide-copy' }}</v-icon>
                          </v-btn>
                        </div>
                        <div v-else class="text-caption text-grey font-italic d-flex align-center gap-1 mt-0.5" style="font-size: 12px;">
                          <v-icon size="13" color="grey">lucide-phone-off</v-icon>
                          <span>Chưa công khai SĐT</span>
                        </div>
                      </div>
                    </div>

                    <!-- QR Code Thumbnail (Click to zoom) -->
                    <div
                      v-if="getContactCardData(msg)?.qrCodeUrl && !failedContactQr[msg.id]"
                      class="contact-card-qr-box flex-shrink-0 cursor-pointer"
                      title="Bấm để phóng to mã QR"
                      @click.stop="openSingleImagePreview(getContactCardData(msg)!.qrCodeUrl!, 'Mã QR Zalo - ' + (getContactCardData(msg)?.name || 'Danh thiếp'))"
                    >
                      <img
                        :src="getContactCardData(msg)!.qrCodeUrl"
                        alt="QR Code"
                        class="contact-card-qr-img"
                        @error="failedContactQr[msg.id] = true"
                      />
                    </div>
                  </div>

                  <!-- Footer Action Buttons -->
                  <div class="contact-card-actions mt-3 pt-2 d-flex align-center gap-2">
                    <v-btn
                      v-if="getContactCardData(msg)?.phone"
                      size="x-small"
                      variant="elevated"
                      color="primary"
                      class="text-none font-weight-bold flex-grow-1 elevation-1"
                      style="height: 28px; border-radius: 6px; font-size: 12px;"
                      @click.stop="copyPhoneNumber(getContactCardData(msg)!.phone)"
                    >
                      <v-icon size="13" class="mr-1">{{ copiedPhone === getContactCardData(msg)?.phone ? 'lucide-check' : 'lucide-copy' }}</v-icon>
                      {{ copiedPhone === getContactCardData(msg)?.phone ? 'Đã chép SĐT' : 'Sao chép SĐT' }}
                    </v-btn>
                    <v-btn
                      v-if="getContactCardData(msg)?.phone"
                      size="x-small"
                      variant="tonal"
                      color="primary"
                      class="text-none font-weight-bold flex-grow-1"
                      style="height: 28px; border-radius: 6px; font-size: 12px;"
                      :href="`tel:${getContactCardData(msg)!.phone}`"
                      tag="a"
                      target="_blank"
                    >
                      <v-icon size="13" class="mr-1">lucide-phone-call</v-icon>
                      Gọi điện
                    </v-btn>
                    <v-btn
                      v-if="getContactCardData(msg)?.qrCodeUrl && !failedContactQr[msg.id]"
                      size="x-small"
                      variant="outlined"
                      color="primary"
                      class="text-none font-weight-bold flex-grow-1"
                      style="height: 28px; border-radius: 6px; font-size: 12px;"
                      @click.stop="openSingleImagePreview(getContactCardData(msg)!.qrCodeUrl!, 'Mã QR Zalo - ' + (getContactCardData(msg)?.name || 'Danh thiếp'))"
                    >
                      <v-icon size="13" class="mr-1">lucide-qr-code</v-icon>
                      Xem QR
                    </v-btn>
                  </div>
                </div>
              </div>
              <!-- Default text -->
              <div v-else class="message-text-content" v-html="parseDisplayContentHtml(msg.content)"></div>
              <!-- Timestamp & Sending Status -->
              <div class="text-caption msg-time d-flex align-center" :class="[
                isTransparentBubble(msg) ? 'text-grey justify-end' : (
                  msg.isNote ? 'msg-time-note' : (
                    msg.senderType === 'self' ? 'msg-time-self justify-end' : 'msg-time-contact justify-start'
                  )
                )
              ]">
                <span v-if="msg.isAi" class="mr-1 font-weight-bold" style="font-size: 10px; color: #10b981; background: rgba(16, 185, 129, 0.15); padding: 1px 4px; border-radius: 4px;">AI</span>
                <span>{{ formatMessageTime(msg.sentAt) }}</span>
                <!-- Status icon for self messages -->
                <span v-if="msg.senderType === 'self' && msg.status === 'sending'" class="ml-1 d-inline-flex align-center" title="Đang gửi...">
                  <v-progress-circular indeterminate size="10" width="1.5" color="grey" />
                </span>
                <span v-else-if="msg.senderType === 'self' && msg.status === 'failed'" class="ml-1 d-inline-flex align-center text-error" title="Gửi thất bại">
                  <v-icon size="13" color="error">lucide-alert-circle</v-icon>
                </span>
                <span v-else-if="msg.senderType === 'self' && msg.status === 'sent'" class="ml-1 d-inline-flex align-center text-primary" title="Đã gửi">
                  <v-icon size="12">lucide-check</v-icon>
                </span>
              </div>

              <!-- Bulk Message Send Progress Badge -->
              <div v-if="(msg as any).sendStats" class="w-100 mt-1.5 d-flex align-center gap-1 flex-wrap">
                <v-chip
                  v-if="(msg as any).sendStats.status === 'sending'"
                  size="x-small"
                  color="primary"
                  variant="tonal"
                  class="font-weight-medium"
                  style="height: 22px; font-size: 11px;"
                >
                  <v-progress-circular indeterminate size="11" width="1.5" class="mr-1" />
                  Đang gửi {{ (msg as any).sendStats.sentCount }}/{{ (msg as any).sendStats.totalCount }}
                </v-chip>
                <v-chip
                  v-else-if="(msg as any).sendStats.status === 'success'"
                  size="x-small"
                  color="success"
                  variant="flat"
                  class="font-weight-medium cursor-pointer"
                  style="height: 22px; font-size: 11px;"
                  title="Bấm để xem danh sách người nhận"
                  @click.stop="openBulkStatsDialog(msg)"
                >
                  <v-icon start size="13">lucide-check-circle-2</v-icon>
                  Đã gửi xong ({{ (msg as any).sendStats.sentCount }}/{{ (msg as any).sendStats.totalCount }})
                </v-chip>
                <v-chip
                  v-else-if="(msg as any).sendStats.status === 'partial' || (msg as any).sendStats.status === 'error'"
                  size="x-small"
                  :color="(msg as any).sendStats.failedCount > 0 ? 'error' : 'warning'"
                  variant="tonal"
                  class="font-weight-medium cursor-pointer"
                  style="height: 22px; font-size: 11px;"
                  title="Bấm để xem chi tiết kết quả gửi và danh sách lỗi"
                  @click.stop="openBulkStatsDialog(msg)"
                >
                  <v-icon start size="13">{{ (msg as any).sendStats.failedCount > 0 ? 'lucide-alert-triangle' : 'lucide-alert-circle' }}</v-icon>
                  Đã gửi {{ (msg as any).sendStats.sentCount }}/{{ (msg as any).sendStats.totalCount }}
                  <span v-if="(msg as any).sendStats.failedCount > 0" class="ml-0.5 font-weight-bold">({{ (msg as any).sendStats.failedCount }} lỗi - Xem)</span>
                </v-chip>
              </div>

              <!-- Error & Retry toolbar for failed message -->
              <div v-if="msg.senderType === 'self' && msg.status === 'failed'" class="msg-failed-actions mt-1 pt-1 border-t d-flex align-center justify-space-between gap-1">
                <span class="text-caption text-error font-weight-medium d-flex align-center" style="font-size: 11px;">
                  <v-icon size="12" color="error" class="mr-1">lucide-alert-triangle</v-icon>
                  Chưa gửi được
                </span>
                <div class="d-flex align-center gap-1">
                  <v-btn
                    size="x-small"
                    variant="tonal"
                    color="primary"
                    density="compact"
                    class="text-none font-weight-bold px-1.5"
                    style="height: 22px; font-size: 11px;"
                    title="Thử gửi lại tin nhắn này"
                    @click.stop="handleRetry(msg)"
                  >
                    <v-icon size="11" class="mr-0.5">lucide-rotate-cw</v-icon> Thử lại
                  </v-btn>
                  <v-btn
                    size="x-small"
                    variant="tonal"
                    color="warning"
                    density="compact"
                    class="text-none font-weight-bold px-1.5"
                    style="height: 22px; font-size: 11px;"
                    title="Đưa nội dung trở lại ô nhập để không bị mất"
                    @click.stop="handleRestore(msg)"
                  >
                    <v-icon size="11" class="mr-0.5">lucide-edit-3</v-icon> Khôi phục
                  </v-btn>
                </div>
              </div>

              <!-- Reaction Summary Pill on message -->
              <div
                v-if="msg.reactions && msg.reactions.length > 0"
                class="reaction-summary-pill"
                :class="msg.senderType === 'self' ? 'reaction-pill-self' : 'reaction-pill-contact'"
                @click.stop="openReactionDetail(msg)"
                title="Xem chi tiết cảm xúc"
              >
                <span v-for="distinct in getDistinctReactions(msg)" :key="distinct.emoji" class="pill-emoji">
                  {{ distinct.emoji }}
                </span>
                <span class="pill-count font-weight-bold">{{ getTotalReactionsCount(msg) }}</span>
              </div>
            </div>
          </div>
        </div>

          <!-- AI Context End Marker Divider -->
          <div
            v-if="isContextEnd(msg)"
            class="w-100 d-flex justify-center my-3 ai-context-boundary-divider ai-context-end"
          >
            <div class="ai-context-pill ai-context-end-pill elevation-2 d-flex align-center gap-2 px-3 py-1.5 rounded-pill">
              <v-icon size="15" color="white">lucide-flag</v-icon>
              <span class="ai-context-pill-title">Kết thúc ngữ cảnh AI</span>
              <span class="ai-context-pill-sub d-none d-sm-inline">(AI dừng đọc tại đây)</span>
              <button
                type="button"
                class="ai-context-close-btn ml-1.5"
                title="Xóa mốc kết thúc"
                @click.stop="$emit('set-context-boundary', { endMessageId: null })"
              >
                <v-icon size="13" color="white">lucide-x</v-icon>
              </button>
            </div>
          </div>
        </template>
        <div v-if="!loading && visibleMessages.length === 0" class="text-center pa-8 text-grey">Chưa có tin nhắn</div>
      </div>

      <!-- Input -->
      <div
        v-if="!readonly"
        class="chat-input-area bg-surface"
        :class="{ 'is-drag-over': isDraggingOver }"
        style="position: relative;"
        @paste="handlePaste"
        @dragover="handleDragOver"
        @dragleave="handleDragLeave"
        @drop="handleDrop"
      >
        <!-- Drag & Drop overlay cue -->
        <transition name="fade-transition">
          <div v-if="isDraggingOver" class="chat-drag-overlay d-flex flex-column align-center justify-center">
            <v-icon size="36" color="primary" class="mb-1">lucide-image-plus</v-icon>
            <span class="text-subtitle-2 font-weight-bold text-primary">Thả hình ảnh vào đây để đính kèm</span>
          </div>
        </transition>

        <!-- Mode selection (Reply / Note / Order) -->
        <div class="px-3 pt-2 pb-1 d-flex align-center gap-2 border-b">
          <v-btn
            size="small"
            :color="(!isNoteMode) ? 'primary' : 'grey-darken-1'"
            class="font-weight-bold"
            prepend-icon="lucide-message-square"
            @click="switchToReplyMode"
            style="text-transform: none; border-radius: 4px;"
            :variant="(!isNoteMode) ? 'tonal' : 'text'"
          >
            Trả lời
          </v-btn>
          <!-- Nút Chọn tất cả trên cùng hàng với nút Trả lời -->
          <v-btn
            v-if="isBulkMode"
            size="small"
            :color="isAllBulkSelected ? 'primary' : 'grey-darken-1'"
            class="font-weight-bold"
            :prepend-icon="isAllBulkSelected ? 'lucide-check-square' : 'lucide-square'"
            @click="toggleSelectAllBulkMessages"
            style="text-transform: none; border-radius: 4px;"
            :variant="isAllBulkSelected ? 'tonal' : 'text'"
          >
            {{ isAllBulkSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả' }}
            <span v-if="messages.length > 0" class="ml-1 text-caption font-weight-regular">
              ({{ selectedBulkMsgIds.length }}/{{ messages.length }})
            </span>
          </v-btn>
          <v-btn
            v-if="!isBulkMode"
            size="small"
            :color="isNoteMode ? 'warning' : 'grey-darken-1'"
            class="font-weight-bold"
            prepend-icon="lucide-lock"
            @click="switchToNoteMode"
            style="text-transform: none; border-radius: 4px;"
            :variant="isNoteMode ? 'tonal' : 'text'"
          >
            Ghi chú (Private)
          </v-btn>
          <v-btn
            v-if="!isBulkMode && !hideCreateOrder"
            size="small"
            :color="showOrderPanel ? 'success' : 'grey-darken-1'"
            class="font-weight-bold"
            prepend-icon="lucide-shopping-cart"
            @click="$emit('open-order-panel')"
            style="text-transform: none; border-radius: 6px;"
            :variant="showOrderPanel ? 'tonal' : 'text'"
          >
            Tạo đơn
          </v-btn>
        </div>

        <!-- Confirmation dialog: Note → Reply mode switch -->
        <v-dialog v-model="showSwitchModeDialog" max-width="420" persistent>
          <v-card rounded="lg">
            <v-card-title class="text-body-1 font-weight-bold pa-4 pb-2 d-flex align-center gap-2">
              <v-icon color="warning" size="22">lucide-alert-triangle</v-icon>
              Chuyển sang chế độ Trả lời?
            </v-card-title>
            <v-card-text class="px-4 pb-4 text-body-2">
              Nội dung hiện tại đang ở chế độ <strong>Ghi chú nội bộ</strong>. Nếu chuyển sang <strong>Trả lời</strong>, tin nhắn sẽ được gửi trực tiếp tới khách hàng qua Zalo.
            </v-card-text>
            <v-card-actions class="px-4 pb-4">
              <v-spacer />
              <v-btn variant="text" color="grey-darken-1" @click="showSwitchModeDialog = false">
                Hủy
              </v-btn>
              <v-btn variant="tonal" color="primary" @click="confirmSwitchToReply">
                Chuyển sang Trả lời
              </v-btn>
            </v-card-actions>
          </v-card>
        </v-dialog>

        <!-- Quick messages suggestion dropdown -->
        <div
          v-if="showQuickMessagesDropdown && filteredQuickMessages.length > 0"
          class="quick-messages-dropdown elevation-4 rounded-lg border"
        >
          <div class="pa-2 bg-surface border-b text-caption text-grey d-flex justify-space-between align-center">
            <span class="font-weight-medium">
              Gợi ý tin nhắn nhanh (Nhấn ↑↓ để chọn, Enter để áp dụng)
            </span>
            <v-btn
              icon
              size="x-small"
              variant="text"
              @click="showQuickMessagesDropdown = false"
            >
              <v-icon size="14">lucide-x</v-icon>
            </v-btn>
          </div>
          <div class="quick-messages-list overflow-y-auto" style="max-height: 250px;">
            <div
              v-for="(msg, idx) in filteredQuickMessages"
              :key="msg.id"
              class="quick-message-option-item pa-2.5 cursor-pointer d-flex align-center justify-space-between border-b"
              :class="{ 'active-option': idx === activeQuickMessageIndex, 'note-trigger-option': msg.isNoteTrigger }"
              @click="selectQuickMessage(msg)"
              @mouseenter="activeQuickMessageIndex = idx"
            >
              <div class="flex-grow-1 text-truncate mr-2">
                <div class="d-flex align-center flex-wrap gap-1 mb-0.5">
                  <span class="font-weight-bold text-primary text-body-2">/{{ msg.shortcut }}</span>
                  <span class="text-caption text-grey font-weight-medium">— {{ msg.title }}</span>
                </div>
                <div class="text-caption text-grey-darken-1 text-truncate" style="max-width: 480px;">
                  <span v-if="msg.content?.trim()">{{ msg.content }}</span>
                  <span v-else class="text-grey font-italic">(Chỉ gửi tệp / ảnh đính kèm)</span>
                </div>
              </div>

              <!-- Right: Attachments (images & files) on the far right + selection enter icon -->
              <div class="d-flex align-center gap-2 flex-shrink-0 ml-2">
                <!-- Images preview -->
                <div
                  v-if="getQuickMessageImages(msg).length > 0"
                  class="quick-msg-images-preview d-flex align-center gap-1"
                >
                  <div
                    v-for="(imgUrl, imgIdx) in getQuickMessageImages(msg).slice(0, 3)"
                    :key="imgIdx"
                    class="quick-msg-img-container"
                    :title="`Xem ảnh ${imgIdx + 1}`"
                    @click.stop="openSingleImagePreview(imgUrl, msg.title)"
                  >
                    <img
                      :src="imgUrl"
                      class="quick-msg-thumb"
                      alt="Ảnh mẫu tin nhắn"
                      loading="lazy"
                    />
                  </div>
                </div>

                <!-- Files preview chips -->
                <div
                  v-if="getQuickMessageFiles(msg).length > 0"
                  class="quick-msg-files-preview d-flex align-center gap-1"
                >
                  <v-chip
                    v-for="(fileItem, fIdx) in getQuickMessageFiles(msg).slice(0, 2)"
                    :key="fIdx"
                    size="x-small"
                    variant="tonal"
                    color="primary"
                    class="px-1.5 font-weight-medium text-truncate"
                    style="max-width: 110px; height: 20px;"
                    :title="fileItem.name"
                  >
                    <v-icon size="11" class="mr-1">lucide-paperclip</v-icon>
                    <span class="text-truncate">{{ fileItem.name }}</span>
                  </v-chip>
                  <v-chip
                    v-if="getQuickMessageFiles(msg).length > 2"
                    size="x-small"
                    variant="tonal"
                    color="primary"
                    class="px-1 font-weight-bold"
                    style="height: 20px;"
                  >
                    +{{ getQuickMessageFiles(msg).length - 2 }}
                  </v-chip>
                </div>

                <v-icon v-if="idx === activeQuickMessageIndex" size="16" color="primary">
                  lucide-corner-down-left
                </v-icon>
              </div>
            </div>
          </div>
        </div>

        <!-- Mentions suggestion dropdown -->
        <div
          v-if="showMentionsDropdown && filteredMentionUsers.length > 0"
          class="quick-messages-dropdown elevation-4 rounded-lg border"
        >
          <div class="pa-2 bg-surface border-b text-caption text-grey d-flex justify-space-between align-center">
            <span class="font-weight-medium">
              {{ isNoteMode ? 'Nhắc tên đồng nghiệp nội bộ (Nhấn ↑↓ để chọn, Enter để áp dụng)' : 'Nhắc tên thành viên (Nhấn ↑↓ để chọn, Enter để áp dụng)' }}
            </span>
            <v-btn
              icon
              size="x-small"
              variant="text"
              @click="showMentionsDropdown = false"
            >
              <v-icon size="14">lucide-x</v-icon>
            </v-btn>
          </div>
          <div class="quick-messages-list overflow-y-auto" style="max-height: 220px;">
            <div
              v-for="(u, idx) in filteredMentionUsers"
              :key="u.id"
              class="quick-message-option-item pa-3 cursor-pointer d-flex align-center gap-3 border-b"
              :class="{ 'active-option': idx === activeMentionIndex }"
              @click="selectMentionUser(u)"
              @mouseenter="activeMentionIndex = idx"
            >
              <v-avatar v-if="u.isStaff" size="32" class="border flex-shrink-0" style="background-color: #f5f5f5;">
                <v-img :src="logoLight" alt="Avatar" />
              </v-avatar>
              <v-avatar v-else-if="u.isAll" size="32" color="primary" class="text-white flex-shrink-0">
                <v-icon size="18">lucide-users</v-icon>
              </v-avatar>
              <v-avatar v-else-if="u.avatarUrl" size="32" class="border flex-shrink-0">
                <v-img :src="u.avatarUrl" alt="Avatar" />
              </v-avatar>
              <v-avatar v-else size="32" color="blue-lighten-4" class="text-primary font-weight-bold text-caption flex-shrink-0">
                {{ u.name ? u.name.charAt(0).toUpperCase() : '@' }}
              </v-avatar>

              <div class="flex-grow-1">
                <div class="font-weight-bold text-body-2 mb-0.5" style="line-height: 1.2;">
                  {{ u.name }}
                </div>
                <div class="text-caption text-grey-darken-1" style="line-height: 1.2;">
                  {{ u.subtitle }}
                </div>
              </div>
              <v-icon v-if="idx === activeMentionIndex" size="18" color="primary">
                lucide-corner-down-left
              </v-icon>
            </div>
          </div>
        </div>

        <!-- Quote Reply Preview Bar -->
        <v-expand-transition>
          <div v-if="replyingToMessage" class="px-3 py-2 border-b bg-surface d-flex align-center justify-space-between">
            <div class="d-flex align-center flex-grow-1 text-truncate border-l-3 pl-2 gap-2" style="border-left: 3px solid #ff9800;">
              <img
                v-if="getQuotedMessage({ replyTo: replyingToMessage })?.imageUrl"
                :src="getQuotedMessage({ replyTo: replyingToMessage })!.imageUrl!"
                alt="Hình ảnh"
                class="quoted-message-thumb rounded flex-shrink-0"
              />
              <div class="text-truncate">
                <div class="text-caption font-weight-bold text-warning">
                  Đang trả lời {{ replyingToMessage.senderName || 'Khách hàng' }}
                </div>
                <div class="text-caption text-grey-darken-1 text-truncate" style="max-width: 500px;">
                  {{ getQuotedMessage({ replyTo: replyingToMessage })?.content || replyingToMessage.content }}
                </div>
              </div>
            </div>
            <v-btn
              icon
              size="x-small"
              variant="text"
              color="grey-darken-1"
              @click="replyingToMessage = null"
              class="ml-2"
            >
              <v-icon size="14">lucide-x</v-icon>
            </v-btn>
          </div>
        </v-expand-transition>

        <!-- Pending Attachments Preview Bar -->
        <v-expand-transition>
          <div v-if="pendingAttachments.length > 0" class="pending-attachments-bar px-3 py-2 border-b d-flex align-center gap-2 overflow-x-auto">
            <div
              v-for="att in pendingAttachments"
              :key="att.id"
              class="pending-attachment-item position-relative flex-shrink-0"
            >
              <!-- Image/Video thumbnail -->
              <v-card
                v-if="att.type === 'image' || att.type === 'video'"
                variant="outlined"
                class="rounded-lg overflow-hidden border"
                width="72"
                height="72"
              >
                <v-img :src="att.preview" width="72" height="72" cover style="cursor: pointer;" @click="openSingleImagePreview(att.preview, att.name)" />
                <div v-if="att.type === 'video'" class="d-flex align-center justify-center" style="position: absolute; inset: 0; background: rgba(0,0,0,0.3);">
                  <v-icon color="white" size="24">lucide-play</v-icon>
                </div>
              </v-card>
              <!-- File icon -->
              <v-card
                v-else
                variant="outlined"
                class="rounded-lg d-flex flex-column align-center justify-center border pa-1"
                width="72"
                height="72"
              >
                <v-icon size="24" color="grey-darken-1">lucide-file-text</v-icon>
                <span class="text-caption text-truncate mt-1" style="max-width: 60px; font-size: 9px;">{{ att.name }}</span>
              </v-card>
              <!-- Delete button -->
              <v-btn
                icon
                size="18"
                color="error"
                variant="flat"
                class="position-absolute"
                style="top: -5px; right: -5px; z-index: 10;"
                @click="removePendingAttachment(att.id)"
              >
                <v-icon size="10">lucide-x</v-icon>
              </v-btn>
            </div>
          </div>
        </v-expand-transition>

        <!-- Zalo PC Input & Toolbar Container -->
        <div class="zalo-chat-input-container border-t">
          <!-- 1. Horizontal Toolbar Row (Snug fit) -->
          <div class="zalo-chat-toolbar d-flex align-center px-3 py-0 gap-1">
            <!-- Hidden file input for media and documents -->
            <input type="file" ref="fileInput" class="d-none" multiple @change="handleFileChange" accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.zip,.rar" />

            <!-- Sticker Picker -->
            <v-menu v-if="!isBulkMode" location="top start" :close-on-content-click="false" @update:model-value="onStickerMenuToggle">
              <template #activator="{ props: stickerProps }">
                <button type="button" class="zalo-tool-icon-btn d-flex align-center justify-center" v-bind="stickerProps" title="Gửi Sticker Zalo">
                  <v-icon size="19">lucide-smile-plus</v-icon>
                </button>
              </template>
              <v-card width="330" class="pa-2 zalo-sticker-popover elevation-4">
                <div class="d-flex align-center justify-space-between mb-2 px-1">
                  <span class="text-subtitle-2 font-weight-bold">Nhãn dán Zalo</span>
                  <v-text-field
                    v-model="stickerSearchQuery"
                    placeholder="Tìm sticker..."
                    variant="outlined"
                    density="compact"
                    hide-details
                    append-inner-icon="lucide-search"
                    class="sticker-search-input"
                    @keydown.enter="fetchStickers"
                    style="max-width: 140px;"
                  />
                </div>
                <v-divider class="mb-2"></v-divider>
                <div v-if="loadingStickers" class="d-flex justify-center align-center py-6">
                  <v-progress-circular indeterminate size="24" color="primary"></v-progress-circular>
                </div>
                <div v-else-if="stickersList.length === 0" class="text-center py-6 text-grey text-caption">
                  Không tìm thấy sticker nào cho "{{ stickerSearchQuery }}"
                </div>
                <v-row v-else dense style="max-height: 250px; overflow-y: auto;">
                  <v-col cols="3" v-for="sticker in stickersList" :key="sticker.id">
                    <v-card variant="flat" class="pa-1 text-center cursor-pointer sticker-card-item" @click="sendSticker(sticker)">
                      <v-img :src="sticker.stickerUrl || sticker.stickerWebpUrl" height="60" contain />
                    </v-card>
                  </v-col>
                </v-row>
              </v-card>
            </v-menu>

            <!-- Send Image -->
            <button type="button" class="zalo-tool-icon-btn d-flex align-center justify-center" @click="triggerFileInput" title="Gửi hình ảnh">
              <v-icon size="19">lucide-image</v-icon>
            </button>

            <!-- Attach File -->
            <button type="button" class="zalo-tool-icon-btn d-flex align-center justify-center" @click="triggerFileInput" title="Đính kèm file">
              <v-icon size="19">lucide-paperclip</v-icon>
            </button>

            <!-- Send Contact Card -->
            <button v-if="!isBulkMode" type="button" class="zalo-tool-icon-btn d-flex align-center justify-center" title="Gửi danh thiếp">
              <v-icon size="19">lucide-contact</v-icon>
            </button>

            <!-- Quick Template Messages -->
            <button
              type="button"
              class="zalo-tool-icon-btn d-flex align-center justify-center"
              title="Tin nhắn mẫu nhanh (Gõ /)"
              @click="inputText = '/' + inputText"
            >
              <v-icon size="19">lucide-zap</v-icon>
            </button>

            <!-- Note Mode Switch (CRM Staff only) -->
            <button
              v-if="!isBulkMode"
              type="button"
              class="zalo-tool-icon-btn d-flex align-center justify-center"
              :class="{ 'is-note-active': isNoteMode }"
              @click="isNoteMode = !isNoteMode"
              :title="isNoteMode ? 'Đang bật Ghi chú nội bộ (Khách không thấy)' : 'Chuyển sang Ghi chú nội bộ'"
            >
              <v-icon size="19">lucide-sticky-note</v-icon>
            </button>
          </div>

          <!-- 2. Text Input Row (Aligned with hint text) -->
          <div class="zalo-chat-input-row d-flex align-start px-4 pb-3 pt-1 gap-2">
            <v-textarea
              v-model="inputText"
              :placeholder="placeholderText"
              variant="plain"
              density="compact"
              hide-details
              auto-grow
              rows="2"
              max-rows="8"
              @keydown.down.exact.prevent="handleQuickMsgKeyDown"
              @keydown.up.exact.prevent="handleQuickMsgKeyUp"
              @keydown.enter.exact.prevent="handleQuickMsgKeyEnter"
              @paste="handlePaste"
              class="zalo-input-textarea flex-grow-1"
              :class="{ 'note-mode-textarea': isNoteMode }"
            />

            <!-- Right Actions: Emoji Picker + Send/Like Button -->
            <div class="d-flex align-center gap-1.5 flex-shrink-0" style="margin-top: 4px;">
              <!-- Emoji Picker -->
              <v-menu location="top end" :close-on-content-click="false">
                <template #activator="{ props: smileProps }">
                  <button type="button" class="zalo-tool-icon-btn d-flex align-center justify-center" v-bind="smileProps" title="Biểu tượng cảm xúc">
                    <v-icon size="20">lucide-smile</v-icon>
                  </button>
                </template>
                <v-card width="340" class="pa-2 elevation-4">
                  <div class="text-subtitle-2 font-weight-bold mb-2 px-1">Biểu tượng cảm xúc</div>
                  <v-divider class="mb-2"></v-divider>
                  <div class="d-flex flex-wrap" style="max-height: 260px; overflow-y: auto;">
                    <div v-for="emoji in standardEmojis" :key="emoji" class="pa-1.5 text-center cursor-pointer emoji-item" @click="insertEmoji(emoji)">
                      {{ emoji }}
                    </div>
                  </div>
                </v-card>
              </v-menu>

              <!-- Send Button or Thumbs-up (Like) Button -->
              <button
                v-if="inputText.trim() || pendingAttachments.length > 0"
                type="button"
                class="zalo-send-circle-btn d-flex align-center justify-center"
                :disabled="!canSend || sending"
                @click="handleSend"
                title="Gửi tin nhắn (Enter)"
              >
                <v-icon size="16" color="white">lucide-send</v-icon>
              </button>
              <button
                v-else
                type="button"
                class="zalo-like-btn d-flex align-center justify-center"
                @click="sendLikeEmoji"
                title="Gửi nút thích 👍"
              >
                <v-icon size="22" color="#f59e0b">lucide-thumbs-up</v-icon>
              </button>
            </div>
          </div>
          
          <!-- No Tab Tạo Đơn since it's moved to a right drawer -->
        </div>
      </div>
    </template>

    <!-- Modern Image Viewer Modal with Zoom, Pan, Rotate, and Gallery Navigation -->
    <ImageViewerModal
      v-model="showImageViewer"
      :images="standaloneViewerImages.length > 0 ? standaloneViewerImages : conversationImages"
      :initial-index="activeViewerIndex"
    />

    <!-- Reaction Detail Dialog (Zalo Style Modal) -->
    <v-dialog v-model="showReactionModal" max-width="420" scrollable>
      <v-card class="rounded-xl reaction-detail-dialog elevation-4">
        <!-- Drag bar handle -->
        <div class="d-flex justify-center pt-3 pb-1">
          <div class="drag-bar-indicator"></div>
        </div>

        <!-- Reaction Category Tabs -->
        <div class="reaction-tabs-header px-4 pt-1 d-flex align-center">
          <div
            class="reaction-tab-item cursor-pointer"
            :class="{ 'active-tab': activeReactionTab === 'all' }"
            @click="activeReactionTab = 'all'"
          >
            <span class="font-weight-medium">Tất cả</span>
            <span class="ml-1 text-body-2 font-weight-bold">{{ getTotalReactionsCount(selectedReactionMsg) }}</span>
          </div>

          <div
            v-for="item in modalDistinctReactions"
            :key="item.emoji"
            class="reaction-tab-item cursor-pointer ml-3 d-flex align-center"
            :class="{ 'active-tab': activeReactionTab === item.emoji }"
            @click="activeReactionTab = item.emoji"
          >
            <span class="mr-1 pill-emoji">{{ item.emoji }}</span>
            <span class="text-body-2 font-weight-bold">{{ item.count }}</span>
          </div>
        </div>

        <!-- User Reaction List (Grouped by User as in Zalo) -->
        <v-card-text class="pa-3" style="max-height: 380px; min-height: 160px;">
          <div v-if="groupedReactionUsers.length === 0" class="text-center py-8 text-grey text-body-2">
            Không có cảm xúc nào
          </div>

          <div
            v-for="user in groupedReactionUsers"
            :key="user.uid"
            class="reaction-user-row d-flex align-center justify-space-between pa-2 px-3 mb-2 rounded-lg"
          >
            <div class="d-flex align-center flex-grow-1 mr-2">
              <v-avatar size="44" class="mr-3 avatar-container position-relative">
                <v-img v-if="user.avatarUrl" :src="user.avatarUrl" />
                <v-avatar v-else color="grey-lighten-3" size="44">
                  <v-icon icon="lucide-user" color="grey-darken-1" size="22" />
                </v-avatar>
              </v-avatar>
              <div class="user-reaction-info">
                <div class="font-weight-bold text-body-2 text-graphite">
                  {{ user.userName }}
                </div>
                <div class="d-flex align-center mt-1">
                  <!-- On 'all' tab: list all emojis and total count -->
                  <template v-if="activeReactionTab === 'all'">
                    <span v-for="re in user.reactions" :key="re.emoji" class="mr-1.5 user-row-emoji">
                      {{ re.emoji }}
                    </span>
                    <span class="text-caption text-grey-darken-1 font-weight-bold ml-0.5">{{ user.displayCount }}</span>
                  </template>

                  <!-- On specific emoji tab: show ONLY this emoji and its count for this user -->
                  <template v-else>
                    <span class="mr-1.5 user-row-emoji">
                      {{ activeReactionTab }}
                    </span>
                    <span class="text-caption text-grey-darken-1 font-weight-bold">{{ user.displayCount }}</span>
                  </template>
                </div>
              </div>
            </div>

            <!-- "Gỡ" button if this is self reaction -->
            <button
              v-if="user.isSelf"
              class="reaction-remove-pill-btn"
              @click="removeSelfReactionInModal"
            >
              Gỡ
            </button>
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>

    <!-- Dialog xác nhận thu hồi tin nhắn trên Zalo -->
    <v-dialog v-model="undoDialogVisible" max-width="440">
      <v-card class="rounded-xl pa-4">
        <div class="d-flex align-center gap-2 mb-2 text-warning">
          <v-icon size="22">lucide-alert-triangle</v-icon>
          <span class="text-h6 font-weight-bold" style="font-size: 17px !important;">Thu hồi tin nhắn</span>
        </div>
        <p class="text-body-2 text-grey-darken-1 mb-4" style="line-height: 1.5;">
          Tin nhắn này sẽ được thu hồi trên ứng dụng Zalo của khách hàng và xóa khỏi hệ thống.
        </p>
        <div class="d-flex justify-end gap-2">
          <v-btn variant="text" class="text-none font-weight-medium" @click="undoDialogVisible = false" :disabled="undoLoading">
            Hủy
          </v-btn>
          <v-btn color="warning" variant="flat" class="text-none font-weight-bold" :loading="undoLoading" @click="executeUndoMessage">
            <v-icon start size="16">lucide-undo-2</v-icon>
            Thu hồi trên Zalo
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Dialog gửi lời mời kết bạn Zalo -->
    <v-dialog v-model="friendDialogVisible" max-width="460">
      <v-card class="rounded-xl pa-4">
        <div class="d-flex align-center justify-space-between mb-3 pb-2 border-b">
          <div class="d-flex align-center gap-2 text-primary font-weight-bold">
            <v-icon size="20">lucide-user-plus</v-icon>
            <span style="font-size: 16px;">Gửi lời mời kết bạn Zalo</span>
          </div>
          <v-btn icon size="x-small" variant="text" @click="friendDialogVisible = false">
            <v-icon size="16">lucide-x</v-icon>
          </v-btn>
        </div>
        <p class="text-caption text-grey-darken-1 mb-2">
          Gửi lời mời kết bạn từ tài khoản <strong>{{ conversation?.zaloAccount?.displayName || 'Zalo' }}</strong> đến khách hàng <strong>{{ getContactDisplayName(conversation) }}</strong>:
        </p>
        <v-textarea
          v-model="friendGreetingMsg"
          rows="3"
          variant="outlined"
          density="comfortable"
          counter
          maxlength="150"
          placeholder="Nhập lời chào kết bạn..."
          class="mb-2"
        />
        <div class="d-flex justify-end gap-2">
          <v-btn variant="text" class="text-none" @click="friendDialogVisible = false" :disabled="actionFriendLoading">
            Hủy
          </v-btn>
          <v-btn color="primary" variant="flat" class="text-none font-weight-bold" :loading="actionFriendLoading" @click="handleSendFriendRequest">
            <v-icon start size="16">lucide-send</v-icon>
            Gửi lời mời
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Dialog chi tiết kết quả gửi tin nhắn hàng loạt (Hiện thị lỗi danh sách khách hàng) -->
    <v-dialog v-model="bulkStatsDialogVisible" width="620" max-width="95vw" scrollable>
      <v-card v-if="activeBulkStatsMsg" class="rounded-xl overflow-hidden d-flex flex-column" style="max-height: 85vh;">
        <!-- Header -->
        <div class="px-5 py-3.5 border-b d-flex align-center justify-space-between bg-surface flex-shrink-0">
          <div class="d-flex align-center gap-2">
            <v-icon size="20" color="primary">lucide-layers</v-icon>
            <div>
              <div class="text-subtitle-1 font-weight-bold">Chi tiết gửi tin nhắn hàng loạt</div>
              <div class="text-caption text-grey">Danh sách người nhận và chi tiết lỗi gửi</div>
            </div>
          </div>
          <v-btn icon size="small" variant="text" @click="bulkStatsDialogVisible = false">
            <v-icon size="18">lucide-x</v-icon>
          </v-btn>
        </div>

        <!-- Summary Stats Pills -->
        <div class="px-5 py-2.5 border-b bg-surface d-flex align-center gap-2 flex-wrap flex-shrink-0">
          <v-chip size="small" variant="tonal" color="primary" class="font-weight-medium">
            Tổng số: {{ activeBulkStatsMsg.sendStats?.totalCount || 0 }}
          </v-chip>
          <v-chip size="small" variant="tonal" color="success" class="font-weight-medium">
            Thành công: {{ activeBulkStatsMsg.sendStats?.sentCount || 0 }}
          </v-chip>
          <v-chip
            v-if="(activeBulkStatsMsg.sendStats?.failedCount || 0) > 0"
            size="small"
            variant="tonal"
            color="error"
            class="font-weight-bold"
          >
            Thất bại: {{ activeBulkStatsMsg.sendStats?.failedCount }}
          </v-chip>

          <v-spacer />

          <!-- Filter Tab: Tất cả / Lỗi / Thành công -->
          <v-btn-toggle
            v-model="bulkStatsFilterTab"
            mandatory
            density="compact"
            variant="outlined"
            rounded="lg"
          >
            <v-btn value="all" size="x-small" class="text-none">Tất cả</v-btn>
            <v-btn value="failed" size="x-small" class="text-none" color="error">
              Lỗi ({{ (activeBulkStatsMsg.sendStats?.failedCount || 0) }})
            </v-btn>
            <v-btn value="success" size="x-small" class="text-none" color="success">
              Thành công
            </v-btn>
          </v-btn-toggle>
        </div>

        <!-- Recipients List with Error Details -->
        <div class="flex-grow-1 overflow-y-auto px-4 py-3">
          <div v-if="filteredBulkRecipientResults.length === 0" class="text-center py-8 text-caption text-grey">
            Không có khách hàng nào trong mục này
          </div>

          <div
            v-for="r in filteredBulkRecipientResults"
            :key="r.recipientId"
            class="pa-3 mb-2 rounded-lg border d-flex flex-column gap-1 bg-surface"
            :class="{ 'border-error bg-red-lighten-5': r.status === 'failed' }"
          >
            <div class="d-flex align-center justify-space-between">
              <div class="d-flex align-center gap-2 overflow-hidden min-w-0">
                <v-avatar size="28" color="primary">
                  <span class="text-white font-weight-bold text-caption" style="font-size: 11px;">
                    {{ (r.name || 'K').charAt(0).toUpperCase() }}
                  </span>
                </v-avatar>
                <span class="text-body-2 font-weight-bold text-truncate">{{ r.name }}</span>
              </div>

              <!-- Status Badge -->
              <v-chip
                size="x-small"
                :color="r.status === 'success' ? 'success' : (r.status === 'failed' ? 'error' : 'warning')"
                variant="flat"
                class="font-weight-bold"
              >
                {{ r.status === 'success' ? 'Thành công' : (r.status === 'failed' ? 'Thất bại' : 'Đang gửi') }}
              </v-chip>
            </div>

            <!-- Error reason (Highlight if failed) -->
            <div v-if="r.status === 'failed' && r.error" class="text-caption text-error font-weight-medium d-flex align-center gap-1.5 mt-1 pl-1">
              <v-icon size="14" color="error" class="flex-shrink-0">lucide-alert-circle</v-icon>
              <span>{{ r.error }}</span>
            </div>
            <div v-if="r.sentAt" class="text-caption text-grey pl-1" style="font-size: 10.5px;">
              Thời gian: {{ new Date(r.sentAt).toLocaleTimeString('vi-VN') }}
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="px-5 py-3 border-t bg-surface d-flex align-center justify-space-between flex-shrink-0">
          <v-btn variant="tonal" density="comfortable" class="text-none rounded-lg" @click="bulkStatsDialogVisible = false">
            Đóng
          </v-btn>

          <v-btn
            v-if="(activeBulkStatsMsg.sendStats?.failedCount || 0) > 0"
            color="primary"
            variant="flat"
            density="comfortable"
            prepend-icon="lucide-rotate-cw"
            class="text-none font-weight-bold rounded-lg"
            :loading="isMsgSending(activeBulkStatsMsg.id)"
            @click="handleRetryFailedRecipients(activeBulkStatsMsg)"
          >
            Gửi lại cho {{ activeBulkStatsMsg.sendStats?.failedCount }} khách hàng lỗi
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Sync snackbar -->
    <v-snackbar v-model="syncSnack.show" :color="syncSnack.color" timeout="3000">{{ syncSnack.text }}</v-snackbar>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, nextTick, computed, onMounted } from 'vue';
import type { Conversation, Message, MessageReactionItem } from '@/composables/use-chat';
import { api } from '@/api/index';
import logoLight from '@/assets/logo-light.png';
import ImageViewerModal from '@/components/common/ImageViewerModal.vue';
import { isCallMessage, getCallInfo, isVideoPayload } from '@/utils/call-helpers';
import { useTags } from '@/composables/use-tags';
import { formatChatDividerTime, shouldShowChatDivider } from '@/utils/date-formatters';

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const props = defineProps<{
  conversation: Conversation | null;
  messages: Message[];
  loading: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  sending: boolean;
  showContactPanel?: boolean;
  showOrderPanel?: boolean;
  isMobile?: boolean;
  isBulkMode?: boolean;
  bulkRecipientsCount?: number;
  readonly?: boolean;
  hideHeader?: boolean;
  hideCreateOrder?: boolean;
  sendFn?: (content: string, contentType?: string, isNote?: boolean, replyToId?: string) => Promise<any>;
  sendAttachmentFn?: (file: File) => Promise<any>;
  undoFn?: (conversationId: string, messageId: string) => Promise<any>;
  getFriendStatusFn?: (conversationId: string) => Promise<any>;
  sendFriendRequestFn?: (conversationId: string, msg?: string) => Promise<any>;
  acceptFriendRequestFn?: (conversationId: string) => Promise<any>;
  undoFriendRequestFn?: (conversationId: string) => Promise<any>;
}>();

const emit = defineEmits<{
  send: [content: string, contentType?: string, isNote?: boolean, replyToId?: string];
  'send-attachment': [file: File];
  'send-bulk': [msg: Message];
  'send-bulk-batch': [messageIds: string[]];
  'delete-bulk-message': [messageId: string];
  'retry-message': [tempId: string];
  'retry-attachment': [tempId: string];
  'remove-optimistic-message': [tempId: string];
  'toggle-contact-panel': [];
  'open-order-panel': [];
  'load-more': [];
  'pause-ai': [convId: string];
  'resume-ai': [convId: string];
  'toggle-ai': [convId: string, aiActive: boolean];
  'set-context-boundary': [payload: { startMessageId?: string | null; endMessageId?: string | null; resetDraft?: boolean }];
  'toggle-pin': [payload: { conversationId: string; pinned: boolean }];
  'retry-failed-bulk': [msg: any];
  react: [messageId: string, icon: string];
  back: [];
}>();

// ── Bulk message selection & actions ─────────────────────────────────────────
const selectedBulkMsgIds = ref<string[]>([]);
const bulkStatsDialogVisible = ref(false);
const activeBulkStatsMsg = ref<any>(null);
const bulkStatsFilterTab = ref<'all' | 'failed' | 'success'>('all');

function openBulkStatsDialog(msg: any) {
  activeBulkStatsMsg.value = msg;
  bulkStatsFilterTab.value = (msg.sendStats?.failedCount || 0) > 0 ? 'failed' : 'all';
  bulkStatsDialogVisible.value = true;
}

const filteredBulkRecipientResults = computed(() => {
  const results = activeBulkStatsMsg.value?.sendStats?.recipientResults || [];
  if (bulkStatsFilterTab.value === 'failed') {
    return results.filter((r: any) => r.status === 'failed');
  }
  if (bulkStatsFilterTab.value === 'success') {
    return results.filter((r: any) => r.status === 'success');
  }
  return results;
});

function handleRetryFailedRecipients(msg: any) {
  emit('retry-failed-bulk', msg);
}

const isAllBulkSelected = computed(() => {
  return props.messages.length > 0 && selectedBulkMsgIds.value.length === props.messages.length;
});

function toggleSelectAllBulkMessages() {
  if (isAllBulkSelected.value) {
    selectedBulkMsgIds.value = [];
  } else {
    selectedBulkMsgIds.value = props.messages.map((m) => m.id);
  }
}

function toggleSelectBulkMsg(id: string) {
  const idx = selectedBulkMsgIds.value.indexOf(id);
  if (idx >= 0) {
    selectedBulkMsgIds.value.splice(idx, 1);
  } else {
    selectedBulkMsgIds.value.push(id);
  }
}

function isLastSelectedBulkMsg(id: string): boolean {
  if (selectedBulkMsgIds.value.length === 0) return false;
  return selectedBulkMsgIds.value[selectedBulkMsgIds.value.length - 1] === id;
}

function isMsgSending(id: string): boolean {
  const m = props.messages.find((msg) => msg.id === id);
  return (m as any)?.sendStats?.status === 'sending' || props.sending;
}

function handleDeleteBulkMessage(id: string) {
  const idx = selectedBulkMsgIds.value.indexOf(id);
  if (idx >= 0) {
    selectedBulkMsgIds.value.splice(idx, 1);
  }
  emit('delete-bulk-message', id);
}

function handleTriggerSend(id: string) {
  if (selectedBulkMsgIds.value.length > 0) {
    const batch = [...selectedBulkMsgIds.value];
    selectedBulkMsgIds.value = [];
    emit('send-bulk-batch', batch);
  } else {
    const msg = props.messages.find((m) => m.id === id);
    if (msg) {
      emit('send-bulk', msg);
    }
  }
}

const { getTagStyle, getTagName } = useTags();

const contactTags = computed(() => {
  const raw = props.conversation?.contact?.tags;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of (raw as any[])) {
    const name = typeof item === 'string' ? item.trim() : (item?.name ? String(item.name).trim() : '');
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      result.push(name);
    }
  }
  return result;
});

const tagsBarRef = ref<HTMLElement | null>(null);

function handleTagsWheel(e: WheelEvent) {
  if (!tagsBarRef.value) return;
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    tagsBarRef.value.scrollLeft += e.deltaY;
  }
}

function getContactDisplayName(conv?: Conversation | null): string {
  if (!conv) return 'Khách hàng';
  if (conv.threadType === 'group') {
    return conv.contact?.fullName || 'Nhóm';
  }
  const zaloName = conv.contact?.zaloName?.trim();
  const fullName = conv.contact?.fullName?.trim();

  const isInvalid = (name?: string | null) =>
    !name || name === 'Khách hàng' || name === 'Khách hàng Zalo' || name === 'Unknown';

  if (!isInvalid(fullName)) {
    return fullName!;
  }
  const odooName = (conv.contact as any)?.metadata?.odooName?.trim();
  if (!isInvalid(odooName)) {
    return odooName!;
  }
  if (!isInvalid(zaloName)) {
    return zaloName!;
  }
  return fullName || odooName || zaloName || 'Khách hàng';
}

function isContextStart(msg: Message): boolean {
  if (!props.conversation?.contextStartMsgId) return false;
  return props.conversation.contextStartMsgId === msg.id || props.conversation.contextStartMsgId === msg.zaloMsgId;
}

function isContextEnd(msg: Message): boolean {
  if (!props.conversation?.contextEndMsgId) return false;
  return props.conversation.contextEndMsgId === msg.id || props.conversation.contextEndMsgId === msg.zaloMsgId;
}

// ── Zalo Friend State & Methods ──────────────────────────────────────────────
interface FriendStatusState {
  isFriend: boolean;
  isRequested: boolean;
  isRequesting: boolean;
  loading: boolean;
}

const friendState = ref<FriendStatusState | null>(null);
const friendDialogVisible = ref(false);
const friendGreetingMsg = ref('Xin chào! Mình kết bạn để trao đổi thông tin nhé.');
const actionFriendLoading = ref(false);

async function loadFriendStatus() {
  if (!props.conversation || props.conversation.threadType !== 'user') {
    friendState.value = null;
    return;
  }
  const convId = props.conversation.id;
  friendState.value = { isFriend: false, isRequested: false, isRequesting: false, loading: true };
  try {
    const data = props.getFriendStatusFn
      ? await props.getFriendStatusFn(convId)
      : (await api.get('/zalo/friend-status', { params: { conversationId: convId } })).data;
    if (props.conversation?.id === convId) {
      friendState.value = {
        isFriend: Boolean(data.isFriend),
        isRequested: Boolean(data.isRequested),
        isRequesting: Boolean(data.isRequesting),
        loading: false,
      };
    }
  } catch (err) {
    if (props.conversation?.id === convId) {
      friendState.value = {
        isFriend: false,
        isRequested: false,
        isRequesting: false,
        loading: false,
      };
    }
  }
}

watch(
  () => props.conversation?.id,
  () => {
    loadFriendStatus();
  },
  { immediate: true },
);

function openSendFriendDialog() {
  friendGreetingMsg.value = 'Xin chào! Mình kết bạn để trao đổi thông tin nhé.';
  friendDialogVisible.value = true;
}

async function handleSendFriendRequest() {
  if (!props.conversation) return;
  actionFriendLoading.value = true;
  try {
    if (props.sendFriendRequestFn) {
      await props.sendFriendRequestFn(props.conversation.id, friendGreetingMsg.value);
    } else {
      await api.post('/zalo/friend-request', {
        conversationId: props.conversation.id,
        msg: friendGreetingMsg.value,
      });
    }
    friendDialogVisible.value = false;
    syncSnack.value = { show: true, text: 'Đã gửi lời mời kết bạn thành công', color: 'success' };
    await loadFriendStatus();
  } catch (err: any) {
    const msg = err?.response?.data?.error || err?.message || 'Không thể gửi lời mời kết bạn';
    syncSnack.value = { show: true, text: msg, color: 'error' };
  } finally {
    actionFriendLoading.value = false;
  }
}

async function handleAcceptFriend() {
  if (!props.conversation) return;
  actionFriendLoading.value = true;
  try {
    if (props.acceptFriendRequestFn) {
      await props.acceptFriendRequestFn(props.conversation.id);
    } else {
      await api.post('/zalo/accept-friend', {
        conversationId: props.conversation.id,
      });
    }
    syncSnack.value = { show: true, text: 'Đã chấp nhận kết bạn thành công', color: 'success' };
    await loadFriendStatus();
  } catch (err: any) {
    const msg = err?.response?.data?.error || err?.message || 'Không thể chấp nhận kết bạn';
    syncSnack.value = { show: true, text: msg, color: 'error' };
  } finally {
    actionFriendLoading.value = false;
  }
}

async function handleUndoFriendRequest() {
  if (!props.conversation) return;
  actionFriendLoading.value = true;
  try {
    if (props.undoFriendRequestFn) {
      await props.undoFriendRequestFn(props.conversation.id);
    } else {
      await api.post('/zalo/undo-friend-request', {
        conversationId: props.conversation.id,
      });
    }
    syncSnack.value = { show: true, text: 'Đã thu hồi lời mời kết bạn', color: 'info' };
    await loadFriendStatus();
  } catch (err: any) {
    const msg = err?.response?.data?.error || err?.message || 'Không thể thu hồi lời mời kết bạn';
    syncSnack.value = { show: true, text: msg, color: 'error' };
  } finally {
    actionFriendLoading.value = false;
  }
}

function getSenderBadge(msg: Message) {
  if (msg.isAi) {
    return { name: 'Trợ lý AI', source: 'Hệ thống AI', isCrm: true, icon: 'lucide-bot', color: 'purple' };
  }
  if (msg.isNote) {
    return { name: msg.senderName || msg.repliedBy?.fullName || 'Ghi chú nội bộ', source: 'Ghi chú nội bộ', isCrm: true, icon: 'lucide-sticky-note', color: 'amber-darken-2' };
  }
  // 1. Sent by CRM User via OCMS Web
  if (msg.repliedBy?.fullName) {
    return { name: msg.repliedBy.fullName, source: 'OCMS Web', isCrm: true, icon: 'lucide-user-round', color: 'primary' };
  }
  if (msg.repliedBy?.email) {
    return { name: msg.repliedBy.email, source: 'OCMS Web', isCrm: true, icon: 'lucide-user-round', color: 'primary' };
  }
  // 2. Sent by Zalo account (senderName is populated like "Mỹ Đạt Lapet", "La Pet - Thanh Quyên")
  if (msg.senderName && msg.senderName !== 'Unknown' && msg.senderName !== 'Khách hàng') {
    return { name: msg.senderName, source: 'Tài khoản Zalo', isCrm: false, icon: 'lucide-user', color: 'teal-darken-1' };
  }
  // 3. Fallback to conversation's linked Zalo account display name
  if (props.conversation?.zaloAccount?.displayName) {
    return { name: props.conversation.zaloAccount.displayName, source: 'Tài khoản Zalo', isCrm: false, icon: 'lucide-user', color: 'teal-darken-1' };
  }
  return { name: 'Tài khoản Zalo', source: 'Zalo', isCrm: false, icon: 'lucide-smartphone', color: 'grey-darken-1' };
}

// ── Undo Message Logic ───────────────────────────────────────────────────────
const undoDialogVisible = ref(false);
const messageToUndo = ref<Message | null>(null);
const undoLoading = ref(false);

function openUndoConfirm(msg: Message) {
  messageToUndo.value = msg;
  undoDialogVisible.value = true;
}

async function executeUndoMessage() {
  if (!messageToUndo.value || !props.conversation) return;
  const msg = messageToUndo.value;
  undoLoading.value = true;
  try {
    if (props.undoFn) {
      await props.undoFn(props.conversation.id, msg.id);
    } else {
      await api.post(`/conversations/${props.conversation.id}/messages/${msg.id}/undo`);
      const idx = props.messages?.findIndex(m => m.id === msg.id) ?? -1;
      if (idx !== -1 && props.messages) {
        props.messages.splice(idx, 1);
      } else {
        msg.isDeleted = true;
      }
    }
    undoDialogVisible.value = false;
    syncSnack.value = { show: true, text: 'Đã thu hồi tin nhắn trên Zalo và xóa khỏi hệ thống', color: 'success' };
  } catch (err: any) {
    const errorMsg = err?.response?.data?.error || err?.message || 'Không thể thu hồi tin nhắn';
    syncSnack.value = { show: true, text: errorMsg, color: 'error' };
  } finally {
    undoLoading.value = false;
  }
}

const isNoteMode = ref(false);
const showSwitchModeDialog = ref(false);
const placeholderText = computed(() => {
  return isNoteMode.value
    ? 'Đây là tin nhắn ghi chú nội bộ'
    : 'Nhập tin nhắn, dán ảnh Ctrl+V... (Gõ / để dùng tin nhắn nhanh)';
});

function switchToReplyMode() {
  if (!isNoteMode.value) return; // Already in reply mode
  
  if (isNoteMode.value && inputText.value.trim()) {
    showSwitchModeDialog.value = true;
  } else {
    isNoteMode.value = false;
  }
}

function switchToNoteMode() {
  isNoteMode.value = true;
}

function confirmSwitchToReply() {
  showSwitchModeDialog.value = false;
  isNoteMode.value = false;
}

const quickReactions = [
  { icon: '/-heart', emoji: '❤️', label: 'Yêu thích' },
  { icon: '/-strong', emoji: '👍', label: 'Thích' },
  { icon: ':>', emoji: '😆', label: 'Haha' },
  { icon: ':o', emoji: '😲', label: 'Wow' },
  { icon: ':-((', emoji: '😭', label: 'Buồn' },
  { icon: ':-h', emoji: '😡', label: 'Phẫn nộ' },
];

const extraReactionEmojis = [
  { icon: ':-*', emoji: '😘', label: 'Hôn' },
  { icon: ":')", emoji: '😂', label: 'Cười nước mắt' },
  { icon: '/-rose', emoji: '🌹', label: 'Hoa hồng' },
  { icon: '/-break', emoji: '💔', label: 'Tan vỡ' },
  { icon: '/-weak', emoji: '👎', label: 'Không thích' },
  { icon: ';xx', emoji: '😍', label: 'Mê mẩn' },
  { icon: ';-)', emoji: '😉', label: 'Nháy mắt' },
  { icon: '/-bd', emoji: '🎂', label: 'Sinh nhật' },
  { icon: '/-bome', emoji: '💣', label: 'Bom' },
  { icon: '/-ok', emoji: '👌', label: 'OK' },
  { icon: '/-thanks', emoji: '🙏', label: 'Cảm ơn' },
  { icon: ':))', emoji: '😁', label: 'Cười lớn' },
  { icon: '/-loveu', emoji: '🤟', label: 'Love' },
  { icon: '/-shit', emoji: '💩', label: 'Shit' },
  { icon: '/-beer', emoji: '🍺', label: 'Bia' },
];

const showReactionModal = ref(false);
const selectedReactionMsg = ref<Message | null>(null);
const activeReactionTab = ref('all');

function getNormalizedReactions(reactions: MessageReactionItem[] | undefined): MessageReactionItem[] {
  if (!reactions || reactions.length === 0) return [];
  const result: MessageReactionItem[] = [];
  const selfEmojiMap = new Map<string, MessageReactionItem>();

  const selfName = props.conversation?.zaloAccount?.displayName || 'Bạn';
  const selfAvatar = props.conversation?.zaloAccount?.avatarUrl;

  for (const r of reactions) {
    if (r.isSelf) {
      const emoji = r.emoji || '❤️';
      const count = typeof r.count === 'number' && r.count > 0 ? r.count : 1;
      const existing = selfEmojiMap.get(emoji);
      if (existing) {
        // If there are multiple entries for the same emoji (e.g. Admin + Zalo account), merge count
        existing.count = Math.max(existing.count ?? 1, count);
        if (!existing.avatarUrl && (r.avatarUrl || selfAvatar)) {
          existing.avatarUrl = r.avatarUrl || selfAvatar || undefined;
        }
      } else {
        selfEmojiMap.set(emoji, {
          ...r,
          userName: selfName,
          avatarUrl: r.avatarUrl || selfAvatar || undefined,
          count,
        });
      }
    } else {
      result.push(r);
    }
  }

  for (const selfItem of selfEmojiMap.values()) {
    result.push(selfItem);
  }

  return result;
}

function getDistinctReactions(msg: Message | null): { emoji: string; icon: string; count: number }[] {
  const normReactions = getNormalizedReactions(msg?.reactions);
  if (normReactions.length === 0) return [];
  const map: Record<string, { emoji: string; icon: string; count: number }> = {};

  for (const r of normReactions) {
    const e = r.emoji || '❤️';
    const count = typeof r.count === 'number' && r.count > 0 ? r.count : 1;
    if (!map[e]) {
      map[e] = { emoji: e, icon: r.icon, count: 0 };
    }
    map[e].count += count;
  }
  return Object.values(map);
}

const modalDistinctReactions = computed(() => {
  const distinct = getDistinctReactions(selectedReactionMsg.value);
  // Sort descending by count (highest count first e.g. 👍 22 before ❤️ 1)
  return distinct.sort((a, b) => b.count - a.count);
});

function getTotalReactionsCount(msg: Message | null): number {
  const normReactions = getNormalizedReactions(msg?.reactions);
  if (normReactions.length === 0) return 0;
  return normReactions.reduce((sum, r) => sum + (typeof r.count === 'number' && r.count > 0 ? r.count : 1), 0);
}

function getUserReaction(msg: Message): MessageReactionItem | undefined {
  return msg.reactions?.find(r => r.isSelf);
}

function onToggleReaction(msg: Message, icon: string) {
  emit('react', msg.id, icon);
}

function openReactionDetail(msg: Message) {
  selectedReactionMsg.value = msg;
  activeReactionTab.value = 'all';
  showReactionModal.value = true;
}

interface GroupedUserReaction {
  uid: string;
  userName: string;
  avatarUrl?: string;
  isSelf: boolean;
  totalCount: number;
  reactions: { emoji: string; count: number }[];
  displayCount: number;
}

const groupedReactionUsers = computed(() => {
  const normReactions = getNormalizedReactions(selectedReactionMsg.value?.reactions);
  if (normReactions.length === 0) return [];
  const usersMap: Record<string, GroupedUserReaction> = {};

  for (const r of normReactions) {
    const key = r.isSelf ? 'self' : (r.uid || r.userName || 'unknown');
    const fallbackAvatar = r.isSelf ? props.conversation?.zaloAccount?.avatarUrl : props.conversation?.contact?.avatarUrl;
    const fallbackName = r.isSelf ? (props.conversation?.zaloAccount?.displayName || 'Bạn') : getContactDisplayName(props.conversation);
    const emoji = r.emoji || '❤️';
    const count = typeof r.count === 'number' && r.count > 0 ? r.count : 1;

    if (!usersMap[key]) {
      usersMap[key] = {
        uid: r.uid || key,
        userName: (r.isSelf && props.conversation?.zaloAccount?.displayName) ? props.conversation.zaloAccount.displayName : (r.userName || fallbackName),
        avatarUrl: r.avatarUrl || fallbackAvatar || undefined,
        isSelf: r.isSelf,
        totalCount: 0,
        reactions: [],
        displayCount: 0,
      };
    }

    const userObj = usersMap[key];
    userObj.totalCount += count;
    const existingEmoji = userObj.reactions.find((item) => item.emoji === emoji);
    if (existingEmoji) {
      existingEmoji.count += count;
    } else {
      userObj.reactions.push({ emoji, count });
    }
  }

  const allUsers = Object.values(usersMap);

  if (activeReactionTab.value === 'all') {
    for (const u of allUsers) {
      u.displayCount = u.totalCount;
    }
    return allUsers;
  }

  // Filter users who reacted with the active emoji
  const filtered = allUsers.filter(u => u.reactions.some(re => re.emoji === activeReactionTab.value));
  for (const u of filtered) {
    const matched = u.reactions.find(re => re.emoji === activeReactionTab.value);
    u.displayCount = matched ? matched.count : 0;
  }
  return filtered;
});

function removeSelfReactionInModal() {
  if (selectedReactionMsg.value) {
    emit('react', selectedReactionMsg.value.id, '');
    if (selectedReactionMsg.value.reactions) {
      selectedReactionMsg.value.reactions = selectedReactionMsg.value.reactions.filter(r => !r.isSelf);
    }
  }
}

const inputText = ref('');

// ── Quick Messages (Canned Responses) Autocomplete State ───────────────────
const quickMessages = ref<any[]>([]);
const showQuickMessagesDropdown = ref(false);
const quickMessageSearchQuery = ref('');
const activeQuickMessageIndex = ref(0);

// Mentions and Replies states
const usersList = ref<any[]>([]);
const showMentionsDropdown = ref(false);
const mentionSearchQuery = ref('');
const activeMentionIndex = ref(0);
const replyingToMessage = ref<any | null>(null);

async function fetchQuickMessages() {
  try {
    const res = await api.get('/quick-messages');
    quickMessages.value = res.data.quickMessages || [];
  } catch (err) {
    console.error('Failed to fetch quick messages:', err);
  }
}

async function fetchUsers() {
  try {
    const res = await api.get('/users');
    usersList.value = res.data.users || [];
  } catch (err) {
    console.error('Failed to fetch users:', err);
  }
}

onMounted(() => {
  fetchQuickMessages();
  fetchUsers();
});

watch(() => props.conversation?.id, () => {
  replyingToMessage.value = null; // Clear reply state when conversation changes
  if (quickMessages.value.length === 0) fetchQuickMessages();
  if (usersList.value.length === 0) fetchUsers();
});

const filteredQuickMessages = computed(() => {
  const q = quickMessageSearchQuery.value.trim().toLowerCase();
  if (!q) return quickMessages.value;
  return quickMessages.value.filter(
    (m) =>
      m.shortcut.toLowerCase().includes(q) ||
      m.title.toLowerCase().includes(q) ||
      m.content.toLowerCase().includes(q)
  );
});

interface MentionItem {
  id: string;
  name: string;
  subtitle: string;
  avatarUrl?: string | null;
  isAll?: boolean;
  isStaff?: boolean;
}

const mentionCandidates = computed<MentionItem[]>(() => {
  if (isNoteMode.value) {
    // In note mode: show internal staff
    return (usersList.value || []).map((u) => ({
      id: u.id,
      name: u.fullName || u.email,
      subtitle: u.role === 'owner' ? 'Chủ sở hữu' : (u.role === 'admin' ? 'Quản trị viên' : 'Nhân viên'),
      avatarUrl: null,
      isStaff: true,
    }));
  }

  // In regular Reply/Chat mode: show group members / chat contacts
  const list: MentionItem[] = [];

  if (props.conversation?.threadType === 'group') {
    // 1. Tag all
    list.push({
      id: '-1',
      name: 'All',
      subtitle: 'Nhắc tất cả mọi người trong nhóm',
      isAll: true,
    });

    // 2. Extract distinct members from messages
    const seenUids = new Set<string>();
    const seenNames = new Set<string>();

    for (const m of props.messages || []) {
      if (m.senderType !== 'self' && m.senderName) {
        const uid = m.senderUid || m.senderName;
        if (!seenUids.has(uid) && !seenNames.has(m.senderName.toLowerCase())) {
          seenUids.add(uid);
          seenNames.add(m.senderName.toLowerCase());
          list.push({
            id: uid,
            name: m.senderName,
            subtitle: 'Thành viên nhóm',
            avatarUrl: null,
          });
        }
      }
    }

    // 3. If contact is available and not already added
    if (props.conversation.contact?.fullName && !seenNames.has(props.conversation.contact.fullName.toLowerCase())) {
      list.push({
        id: props.conversation.contact.zaloUid || props.conversation.contact.id,
        name: props.conversation.contact.fullName,
        subtitle: 'Thành viên nhóm',
        avatarUrl: props.conversation.contact.avatarUrl,
      });
    }
  } else {
    // 1-on-1 chat
    if (props.conversation?.contact?.fullName) {
      list.push({
        id: props.conversation.contact.zaloUid || props.conversation.contact.id,
        name: props.conversation.contact.fullName,
        subtitle: 'Khách hàng',
        avatarUrl: props.conversation.contact.avatarUrl,
      });
    }
  }

  return list;
});

const filteredMentionUsers = computed(() => {
  const q = mentionSearchQuery.value.trim().toLowerCase();
  if (!q) return mentionCandidates.value;
  return mentionCandidates.value.filter(
    (item) =>
      item.name.toLowerCase().includes(q) ||
      (item.subtitle && item.subtitle.toLowerCase().includes(q))
  );
});

watch(inputText, (newVal) => {
  // 1. Detect quick message command "/"
  const triggerMatch = newVal.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
  if (triggerMatch) {
    quickMessageSearchQuery.value = triggerMatch[1];
    showQuickMessagesDropdown.value = true;
    showMentionsDropdown.value = false;
    if (activeQuickMessageIndex.value >= filteredQuickMessages.value.length) {
      activeQuickMessageIndex.value = 0;
    }
    return;
  } else {
    showQuickMessagesDropdown.value = false;
  }

  // 2. Detect mention trigger "@" (in both Note mode and Reply/Chat mode)
  const mentionMatch = newVal.match(/(?:^|\s)@([a-zA-Z0-9_\-\s]*)$/);
  if (mentionMatch) {
    mentionSearchQuery.value = mentionMatch[1];
    showMentionsDropdown.value = true;
    showQuickMessagesDropdown.value = false;
    if (activeMentionIndex.value >= filteredMentionUsers.value.length) {
      activeMentionIndex.value = 0;
    }
    return;
  } else {
    showMentionsDropdown.value = false;
  }
});

function selectMentionUser(u: any) {
  const nameToInsert = u.name || u.fullName || u.email;
  const lastIndex = inputText.value.lastIndexOf('@');
  if (lastIndex !== -1) {
    inputText.value = inputText.value.substring(0, lastIndex) + `@${nameToInsert} `;
  }
  showMentionsDropdown.value = false;
}

interface QuickAttachmentItem {
  type: 'image' | 'file';
  url: string;
  name: string;
}

const DOC_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'txt', 'csv',
  'json', 'xml', 'html', 'exe', 'apk', 'dmg', 'iso', 'bin'
]);

const IMAGE_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg', 'heic', 'heif', 'ico', 'tif', 'tiff'
]);

function getFileExtension(pathOrUrl: string): string {
  if (!pathOrUrl || typeof pathOrUrl !== 'string') return '';
  const clean = pathOrUrl.split('?')[0].split('#')[0];
  const parts = clean.split('.');
  return parts.length > 1 ? parts.pop()!.toLowerCase() : '';
}

function isImageAttachment(a: any): boolean {
  if (!a || typeof a !== 'object') return false;
  if (a.type && a.type !== 'image' && a.type !== 'photo') return false;
  if (a.mimeType && !a.mimeType.startsWith('image/')) return false;

  const fileName = a.fileName || a.name || a.title || '';
  const extFromName = getFileExtension(fileName);
  if (extFromName && DOC_EXTENSIONS.has(extFromName)) return false;

  const url = a.url || a.href || a.originalUrl || a.localKey || '';
  if (isZaloFileUrl(url)) return false;

  const extFromUrl = getFileExtension(url);
  if (extFromUrl && DOC_EXTENSIONS.has(extFromUrl)) return false;

  const cleanUrl = url.toLowerCase();
  const isZaloPhoto = cleanUrl.includes('zdn.vn') && (cleanUrl.includes('/jpg/') || cleanUrl.includes('/png/') || cleanUrl.includes('/webp/') || cleanUrl.includes('photo-'));
  const hasImageExt = (extFromName && IMAGE_EXTENSIONS.has(extFromName)) || (extFromUrl && IMAGE_EXTENSIONS.has(extFromUrl));

  // If the attachment points to an HTTP web link that doesn't have an image extension and isn't on Zalo CDN, it's NOT an image!
  if (/^https?:\/\//i.test(url) && !isZaloPhoto && !hasImageExt) {
    return false;
  }
  if (a.originalUrl && /^https?:\/\//i.test(a.originalUrl) && !isZaloPhoto && !hasImageExt) {
    return false;
  }
  if (fileName.startsWith('attachment_') && !isZaloPhoto && !hasImageExt) {
    return false;
  }

  if (a.type === 'image' || a.type === 'photo') return true;
  if (a.mimeType && a.mimeType.startsWith('image/')) return true;
  if (extFromName && IMAGE_EXTENSIONS.has(extFromName)) return true;
  if (extFromUrl && IMAGE_EXTENSIONS.has(extFromUrl)) return true;
  if (isZaloPhoto) return true;

  return false;
}

function isImageUrlPath(url: string): boolean {
  if (!url) return false;
  const clean = url.split('?')[0].toLowerCase();
  return /\.(jpe?g|png|webp|gif|svg|bmp|ico)$/i.test(clean);
}

function isLinkPreviewMessage(msg: Message): boolean {
  const parsed = getParsedContent(msg);
  if (!parsed || typeof parsed.href !== 'string' || !parsed.title) return false;
  return !isImageUrlPath(parsed.href) && !isVideoMessage(msg);
}

function normalizeLinkTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (/^https?:\/\//i.test(text)) return text;
  const encodedUrl = text.match(/^(https?)__(.+?)(_)?$/i);
  if (!encodedUrl) return null;
  return `${encodedUrl[1].toLowerCase()}://${encodedUrl[2]}${encodedUrl[3] ? '/' : ''}`;
}

function getLinkUrl(msg: Message): string | null {
  const parsed = getParsedContent(msg);
  const attachments = Array.isArray((msg as any).attachments) ? (msg as any).attachments : [];
  const fileInfo = (msg as any).fileInfo;
  const titleCandidates = [
    parsed?.title,
    fileInfo?.name,
    fileInfo?.fileName,
    fileInfo?.title,
    ...attachments.flatMap((item: any) => [item?.name, item?.fileName, item?.title]),
  ];
  const titleUrl = titleCandidates.map(normalizeLinkTitle).find(Boolean);
  if (titleUrl) return titleUrl;

  const candidate = parsed?.href || parsed?.url || (!msg.content?.startsWith('{') ? msg.content?.trim() : '');
  return typeof candidate === 'string' && /^https?:\/\//i.test(candidate) ? candidate : null;
}

function isZaloFileUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim().toLowerCase();
  return (
    clean.includes('dlfl.vn') ||
    clean.includes('dlf1.vn') ||
    clean.includes('zfcloud.zdn.vn') ||
    clean.includes('dl.zdn.vn') ||
    clean.includes('d1.zdn.vn') ||
    clean.includes('dlmd.me') ||
    /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z|tar|gz|txt|csv)(\?|$)/i.test(clean)
  );
}

function isLinkMessage(msg: Message): boolean {
  const url = getLinkUrl(msg);
  // Zalo file CDN links and document files must be rendered as File Cards, NOT raw text links!
  if (url && isZaloFileUrl(url)) {
    return false;
  }
  const parsed = getParsedContent(msg);
  const attachments = Array.isArray((msg as any).attachments) ? (msg as any).attachments : [];
  const fileInfo = (msg as any).fileInfo;
  const hasUrlTitle = Boolean([
    parsed?.title,
    fileInfo?.name,
    fileInfo?.fileName,
    fileInfo?.title,
    ...attachments.flatMap((item: any) => [item?.name, item?.fileName, item?.title]),
  ].some((value) => normalizeLinkTitle(value)));
  const isWebUrl = Boolean(url && !isImageUrlPath(url) && !/\.(pdf|docx?|xlsx?|zip|rar)(\?|$)/i.test(url));
  return Boolean(url && (isLinkPreviewMessage(msg) || hasUrlTitle || !msg.content?.startsWith('{') || (msg.contentType === 'file' && isWebUrl)));
}

function getQuickMessageAttachments(msg: any): QuickAttachmentItem[] {
  if (!msg) return [];
  const raw: any[] = [];
  const extract = (val: any) => {
    if (!val) return;
    if (Array.isArray(val)) {
      raw.push(...val);
    } else if (typeof val === 'string') {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) raw.push(...parsed);
        else if (parsed && typeof parsed === 'object') raw.push(parsed);
        else if (val.startsWith('http') || val.startsWith('/')) raw.push({ url: val });
      } catch {
        if (val.startsWith('http') || val.startsWith('/')) raw.push({ url: val });
      }
    } else if (typeof val === 'object') {
      raw.push(val);
    }
  };

  extract(msg.attachments);
  extract(msg.images);
  extract(msg.files);

  return raw.map<QuickAttachmentItem>((a: any) => {
    if (typeof a === 'string') {
      const isImg = isImageUrlPath(a);
      const name = a.split('/').pop()?.split('?')[0] || (isImg ? 'image.jpg' : 'file');
      return { type: isImg ? 'image' : 'file', url: a, name };
    }
    const url = a?.url || a?.href || '';
    const isImg = a?.type === 'image' || (!a?.type && isImageUrlPath(url));
    const name = a?.name || a?.fileName || url.split('/').pop()?.split('?')[0] || (isImg ? 'image.jpg' : 'file');
    return {
      type: (a?.type === 'file' || (!isImg && a?.type !== 'image')) ? 'file' : 'image',
      url,
      name,
    };
  }).filter((a: QuickAttachmentItem) => typeof a.url === 'string' && a.url.trim().length > 0);
}

function getQuickMessageImages(msg: any): string[] {
  return getQuickMessageAttachments(msg)
    .filter(a => a.type === 'image')
    .map(a => a.url);
}

function getQuickMessageFiles(msg: any): QuickAttachmentItem[] {
  return getQuickMessageAttachments(msg).filter(a => a.type === 'file');
}

function selectQuickMessage(msg: any) {
  if (!msg) return;

  let content = msg.content || '';
  if (content && props.conversation?.contact?.fullName) {
    content = content.replace(/{fullName}/g, props.conversation.contact.fullName);
  }

  const match = inputText.value.match(/(?:^|\s)\/[a-zA-Z0-9_-]*$/);

  // Populate text into input area
  if (content.trim()) {
    if (match && typeof match.index === 'number') {
      const index = match.index + (match[0].startsWith(' ') ? 1 : 0);
      inputText.value = inputText.value.slice(0, index) + content;
    } else {
      inputText.value = content;
    }
  } else {
    // Clear the slash trigger even if no text content
    if (match && typeof match.index === 'number') {
      const index = match.index + (match[0].startsWith(' ') ? 1 : 0);
      inputText.value = inputText.value.slice(0, index);
    }
  }

  // Queue ALL attachments (images & files) as pending attachments
  const attachments = getQuickMessageAttachments(msg);
  for (const att of attachments) {
    const isImg = att.type === 'image';
    pendingAttachments.value.push({
      id: generateUUID(),
      url: att.url,
      name: att.name,
      type: isImg ? 'image' : 'file',
      preview: isImg ? att.url : '',
    });
  }

  showQuickMessagesDropdown.value = false;
}

function handleQuickMsgKeyDown() {
  if (showQuickMessagesDropdown.value && filteredQuickMessages.value.length > 0) {
    activeQuickMessageIndex.value = (activeQuickMessageIndex.value + 1) % filteredQuickMessages.value.length;
  } else if (showMentionsDropdown.value && filteredMentionUsers.value.length > 0) {
    activeMentionIndex.value = (activeMentionIndex.value + 1) % filteredMentionUsers.value.length;
  }
}

function handleQuickMsgKeyUp() {
  if (showQuickMessagesDropdown.value && filteredQuickMessages.value.length > 0) {
    activeQuickMessageIndex.value =
      (activeQuickMessageIndex.value - 1 + filteredQuickMessages.value.length) % filteredQuickMessages.value.length;
  } else if (showMentionsDropdown.value && filteredMentionUsers.value.length > 0) {
    activeMentionIndex.value =
      (activeMentionIndex.value - 1 + filteredMentionUsers.value.length) % filteredMentionUsers.value.length;
  }
}

function handleQuickMsgKeyEnter() {
  if (showQuickMessagesDropdown.value && filteredQuickMessages.value.length > 0) {
    selectQuickMessage(filteredQuickMessages.value[activeQuickMessageIndex.value]);
  } else if (showMentionsDropdown.value && filteredMentionUsers.value.length > 0) {
    selectMentionUser(filteredMentionUsers.value[activeMentionIndex.value]);
  } else {
    handleSend();
  }
}
const messagesContainer = ref<HTMLElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

// ── Image Viewer & Gallery State ───────────────────────────────────────────
const showImageViewer = ref(false);
const activeViewerIndex = ref(0);
const standaloneViewerImages = ref<any[]>([]);
const failedImages = ref<Record<string, boolean>>({});
const imageDisplayUrls = ref<Record<string, string>>({});
const imageLoading = ref<Record<string, boolean>>({});
const imageFallbackStage = ref<Record<string, number>>({}); // 1: Zalo CDN, 2: Máy chủ (VM) / NAS

/** Extract direct Zalo CDN image URL (Lớp 1: Siêu tốc từ CDN Zalo) */
function getZaloCdnImageUrl(msg: Message): string | null {
  if (!msg) return null;
  if (isVideoMessage(msg) || isContactCardMessage(msg)) return null;
  if (isLinkMessage(msg) || isLinkPreviewMessage(msg)) return null;
  if (msg.contentType === 'file' || msg.contentType === 'document' || msg.contentType === 'link') return null;

  // 1. Check attachments array for genuine image attachments with remote URLs
  const atts = Array.isArray((msg as any).attachments) ? (msg as any).attachments : [];
  for (const a of atts) {
    if (isImageAttachment(a)) {
      const u = a.originalUrl || a.url || a.href;
      if (u && typeof u === 'string' && u.startsWith('http') && !isZaloFileUrl(u)) {
        return u;
      }
    }
  }

  // 2. Check fileInfo
  if ((msg as any).fileInfo?.url) {
    const u = (msg as any).fileInfo.url;
    if ((msg.contentType === 'image' || (msg as any).fileInfo?.type === 'image') && isImageUrlPath(u) && !isZaloFileUrl(u)) {
      return u;
    }
  }

  // 3. Check mediaUrl
  if ((msg as any).mediaUrl) {
    const u = (msg as any).mediaUrl as string;
    if (msg.contentType === 'image' && isImageUrlPath(u) && !isZaloFileUrl(u)) {
      return u;
    }
  }

  // 4. Check content
  if (msg.contentType === 'image' && msg.content) {
    if (msg.content.startsWith('http') && isImageUrlPath(msg.content) && !isZaloFileUrl(msg.content)) return msg.content;
    try {
      const p = JSON.parse(msg.content);
      const u = p.hdUrl || p.href || p.url || p.thumb;
      if (u && typeof u === 'string' && u.startsWith('http') && !isZaloFileUrl(u)) return u;
    } catch {}
  }

  return null;
}

/** Extract internal server image endpoint (Lớp 2: Máy chủ VM & Lớp 3: Kho lưu NAS) */
function getServerImageUrl(msg: Message): string | null {
  if (!msg) return null;
  if (isVideoMessage(msg) || isContactCardMessage(msg)) return null;
  if (isLinkMessage(msg) || isLinkPreviewMessage(msg)) return null;
  if (msg.contentType === 'file' || msg.contentType === 'document' || msg.contentType === 'link') return null;

  const atts = Array.isArray((msg as any).attachments) ? (msg as any).attachments : [];
  const imageAttIndex = atts.findIndex((a: any) => isImageAttachment(a));
  const mediaAtt = imageAttIndex !== -1 ? atts[imageAttIndex] : null;

  if (msg.id && (mediaAtt || msg.contentType === 'image')) {
    const token = localStorage.getItem('token') || '';
    const idx = imageAttIndex !== -1 ? imageAttIndex : 0;
    return `/api/v1/media/messages/${msg.id}/attachment/${idx}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  }

  if (mediaAtt?.localKey) {
    const safeKey = mediaAtt.localKey.replace(/^(\.\.[\/\\])+/, '');
    return `/uploads/${safeKey}`;
  }

  return null;
}

function onMessageImageLoad(msg: Message) {
  if (msg?.id) {
    imageLoading.value[msg.id] = false;
  }
}

function onMessageImageError(msg: Message | string, event?: Event) {
  const msgId = typeof msg === 'string' ? msg : msg?.id;
  if (!msgId) return;

  const currentStage = imageFallbackStage.value[msgId] || 1;
  const msgObj = typeof msg === 'object' ? msg : props.messages?.find((m) => m.id === msgId);

  // ── 3-TIER RESILIENT FALLBACK (Link Zalo -> Link Máy chủ -> Link NAS) ──
  // Nếu Lớp 1 (Zalo CDN) bị lỗi hoặc link hết hạn, tự động chuyển sang Lớp 2 (Máy chủ) & Lớp 3 (NAS)
  if (currentStage === 1 && msgObj) {
    const serverUrl = getServerImageUrl(msgObj);
    const currentUrl = imageDisplayUrls.value[msgId] || getZaloCdnImageUrl(msgObj);
    if (serverUrl && serverUrl !== currentUrl) {
      imageFallbackStage.value[msgId] = 2; // Đang thử Máy chủ & NAS
      imageDisplayUrls.value[msgId] = serverUrl;
      imageLoading.value[msgId] = true;
      if (event?.target) {
        (event.target as HTMLImageElement).src = serverUrl;
      }
      return;
    }
  }

  // Cả 3 lớp đều không hiển thị được -> Lúc này mới đánh dấu thất bại và hiển thị box không tải được ảnh
  imageLoading.value[msgId] = false;
  failedImages.value[msgId] = true;
}

const conversationImages = computed(() => {
  const list: any[] = [];
  if (!props.messages) return list;
  for (const m of props.messages) {
    if (isUndoSyncMessage(m)) continue;

    // Strictly exclude document, file, link, video, call, audio, or contact messages
    if (
      m.contentType === 'file' ||
      m.contentType === 'document' ||
      m.contentType === 'link' ||
      isVideoMessage(m) ||
      isContactCardMessage(m) ||
      isLinkMessage(m) ||
      m.contentType === 'voice' ||
      m.contentType === 'call' ||
      m.contentType === 'bank_card'
    ) {
      continue;
    }

    const atts = Array.isArray((m as any).attachments) ? (m as any).attachments : [];

    // Filter ONLY genuine image attachments and deduplicate within the message
    const validImageAtts: { a: any; idx: number }[] = [];
    const seenWithinMessage = new Set<string>();

    atts.forEach((a: any, idx: number) => {
      if (!isImageAttachment(a)) return;

      const cleanUrl = (a.originalUrl || a.url || a.href || '').split('?')[0].split('#')[0];
      const cleanBase = cleanUrl.split('/').pop() || '';
      const localKeyBase = (a.localKey || '').split('/').pop() || '';
      const contentKey = cleanBase || localKeyBase || `${m.id}`;

      if (seenWithinMessage.has(contentKey)) {
        return; // Đã nhận diện ảnh từ tầng trước, bỏ qua các bản sao còn lại!
      }
      seenWithinMessage.add(contentKey);
      validImageAtts.push({ a, idx });
    });

    if (validImageAtts.length > 1) {
      for (const { a, idx } of validImageAtts) {
        const token = localStorage.getItem('token') || '';
        const serverUrl = m.id
          ? `/api/v1/media/messages/${m.id}/attachment/${idx}${token ? `?token=${encodeURIComponent(token)}` : ''}`
          : (a.url || a.href || '');
        const zaloUrl = (a.originalUrl || a.url || a.href || '').startsWith('http')
          ? (a.originalUrl || a.url || a.href)
          : '';
        const initialUrl = zaloUrl || serverUrl;
        if (initialUrl) {
          list.push({
            id: `${m.id}_${idx}`,
            url: initialUrl,
            serverUrl: serverUrl,
            caption: a.title || getImageCaption(m) || '',
            sender: m.senderName || (m.senderType === 'self' ? 'Bạn' : getContactDisplayName(props.conversation)),
            date: m.sentAt ? new Date(m.sentAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '',
            title: a.title || getImageCaption(m) || `Ảnh ${list.length + 1}`,
            name: a.fileName || a.name || `image_${m.id}_${idx}.jpg`,
            rawUrl: zaloUrl || serverUrl,
          });
        }
      }
    } else {
      const url = getImageUrl(m);
      if (url) {
        const zaloUrl = getZaloCdnImageUrl(m);
        const serverUrl = getServerImageUrl(m);
        // Nếu ảnh đã fallback thành công trên giao diện chat, dùng luôn URL máy chủ đang hiển thị
        const currentActiveUrl = (m.id && imageDisplayUrls.value[m.id]) ? imageDisplayUrls.value[m.id] : (zaloUrl || url);
        list.push({
          id: m.id,
          url: currentActiveUrl,
          serverUrl: serverUrl || url,
          caption: getImageCaption(m) || '',
          sender: m.senderName || (m.senderType === 'self' ? 'Bạn' : getContactDisplayName(props.conversation)),
          date: m.sentAt ? new Date(m.sentAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '',
          title: getImageCaption(m) || `Ảnh ${list.length + 1}`,
          name: `image_${m.id || list.length + 1}.jpg`,
          rawUrl: zaloUrl || url,
        });
      } else if (m.contentType === 'gif') {
        const parsed = getParsedContent(m);
        if (parsed?.href) {
          list.push({
            id: m.id,
            url: parsed.href,
            serverUrl: parsed.href,
            caption: 'Ảnh động (GIF)',
            sender: m.senderName || (m.senderType === 'self' ? 'Bạn' : getContactDisplayName(props.conversation)),
            date: m.sentAt ? new Date(m.sentAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '',
            title: 'Ảnh GIF',
            name: `gif_${m.id || list.length + 1}.gif`,
            rawUrl: parsed.href,
          });
        }
      }
    }
  }

  // Deduplicate items globally across the conversation
  const seenUrls = new Set<string>();
  const deduplicatedList: any[] = [];
  for (const item of list) {
    // Extra safety: Never allow documents/files into the image viewer list
    const name = item.name || item.title || '';
    const ext = getFileExtension(name) || getFileExtension(item.url) || getFileExtension(item.rawUrl || '');
    if (ext && DOC_EXTENSIONS.has(ext)) {
      continue;
    }

    const rawClean = (item.rawUrl || '').split('?')[0].split('#')[0];
    const cleanBase = rawClean.split('/').pop() || '';
    const key = cleanBase || rawClean || (item.url || '').split('?')[0] || item.id;
    if (key && !seenUrls.has(key)) {
      seenUrls.add(key);
      deduplicatedList.push(item);
    }
  }

  return deduplicatedList;
});

function openMessageImage(msg: Message) {
  const url = (msg.id && imageDisplayUrls.value[msg.id]) || getImageUrl(msg) || (msg.contentType === 'gif' ? getParsedContent(msg)?.href : null);
  if (!url) return;

  const allImgs = conversationImages.value;
  const cleanUrl = url.split('?')[0];
  const originalRemote = getZaloCdnImageUrl(msg);
  const cleanRemote = originalRemote ? originalRemote.split('?')[0] : '';
  const serverUrl = getServerImageUrl(msg) || url;

  const idx = allImgs.findIndex((img) => {
    if (img.id === msg.id || img.id?.startsWith(`${msg.id}_`)) return true;
    if (img.url && img.url.split('?')[0] === cleanUrl) return true;
    if (cleanRemote && img.rawUrl && img.rawUrl.split('?')[0] === cleanRemote) return true;
    return false;
  });

  if (idx !== -1) {
    standaloneViewerImages.value = [];
    activeViewerIndex.value = idx;
  } else {
    const isGif = msg.contentType === 'gif';
    standaloneViewerImages.value = [{
      id: msg.id,
      url,
      serverUrl,
      caption: getImageCaption(msg) || '',
      sender: msg.senderName || (msg.senderType === 'self' ? 'Bạn' : getContactDisplayName(props.conversation)),
      date: msg.sentAt ? new Date(msg.sentAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '',
      title: getImageCaption(msg) || 'Xem ảnh',
      name: `image_${msg.id}.${isGif ? 'gif' : 'jpg'}`,
      rawUrl: originalRemote || url,
    }];
    activeViewerIndex.value = 0;
  }
  showImageViewer.value = true;
}

function openSingleImagePreview(url: string, title = 'Xem ảnh') {
  const cleanExt = url.startsWith('blob:') ? 'jpg' : (url.split('?')[0].split('.').pop()?.toLowerCase() || 'jpg');
  const validExt = ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(cleanExt) ? cleanExt : 'jpg';
  const name = title.includes('.') ? title : `${title}.${validExt}`;
  standaloneViewerImages.value = [{ url, title, name, rawUrl: url }];
  activeViewerIndex.value = 0;
  showImageViewer.value = true;
}
const syncSnack = ref({ show: false, text: '', color: 'success' });

// ── Pending Attachments Queue ────────────────────────────────────────────────
interface PendingAttachment {
  id: string;
  file?: File;
  url?: string;
  name: string;
  type: 'image' | 'video' | 'file';
  preview: string;
}

const pendingAttachments = ref<PendingAttachment[]>([]);

const canSend = computed(() => {
  return !!(inputText.value.trim() || pendingAttachments.value.length > 0);
});

function removePendingAttachment(id: string) {
  const idx = pendingAttachments.value.findIndex(a => a.id === id);
  if (idx !== -1) {
    const att = pendingAttachments.value[idx];
    // Revoke blob URL to free memory
    if (att.file && att.preview.startsWith('blob:')) {
      URL.revokeObjectURL(att.preview);
    }
    pendingAttachments.value.splice(idx, 1);
  }
}

function getAttachmentType(file: File): 'image' | 'video' | 'file' {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  return 'file';
}

function getFilePreview(file: File, type: 'image' | 'video' | 'file'): string {
  if (type === 'image' || type === 'video') {
    return URL.createObjectURL(file);
  }
  return '';
}

function triggerFileInput() {
  fileInput.value?.click();
}

async function handleFileChange(event: Event) {
  const target = event.target as HTMLInputElement;
  if (target.files && target.files.length > 0) {
    const files = Array.from(target.files);
    processPastedFiles(files);
    target.value = ''; // Reset input
  }
}

// ── Clipboard Paste & Drag-Drop Handling ─────────────────────────────────────
const isDraggingOver = ref(false);
let dragTimer: any = null;
let lastProcessedPasteEvent: ClipboardEvent | null = null;

function processPastedFiles(files: File[]) {
  if (!files || files.length === 0) return;

  // Auto-switch to reply mode if in note mode, because note messages do not send attachments
  if (isNoteMode.value) {
    isNoteMode.value = false;
  }

  let imageCount = 0;
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const type = getAttachmentType(file);

    // Generate friendly timestamped filename if generic
    let fileName = file.name;
    if (!fileName || fileName === 'image.png' || fileName === 'blob') {
      const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
      const timeStr = new Date().toTimeString().split(' ')[0].replace(/:/g, '');
      fileName = `dan_anh_${timeStr}_${i + 1}.${ext}`;
    }
    const cleanFile = new File([file], fileName, { type: file.type || 'image/png' });

    pendingAttachments.value.push({
      id: generateUUID(),
      file: cleanFile,
      name: fileName,
      type,
      preview: getFilePreview(cleanFile, type),
    });
    if (type === 'image') imageCount++;
  }

  if (imageCount > 0) {
    syncSnack.value = {
      show: true,
      text: `Đã đính kèm ${imageCount} hình ảnh vào khung chat`,
      color: 'success',
    };
  } else if (files.length > 0) {
    syncSnack.value = {
      show: true,
      text: `Đã đính kèm ${files.length} tệp vào khung chat`,
      color: 'success',
    };
  }
}

function handlePaste(e: ClipboardEvent) {
  // Prevent duplicate execution if event bubbles from textarea to parent container
  if (lastProcessedPasteEvent === e) return;
  lastProcessedPasteEvent = e;

  const clipboardData = e.clipboardData;
  if (!clipboardData) return;

  const items = clipboardData.items;
  const files: File[] = [];

  if (items && items.length > 0) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/') || item.kind === 'file') {
        const file = item.getAsFile();
        if (file && (file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(file.name))) {
          files.push(file);
        }
      }
    }
  }

  // Fallback to clipboardData.files if items didn't populate files
  if (files.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i++) {
      const file = clipboardData.files[i];
      if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(file.name)) {
        files.push(file);
      }
    }
  }

  if (files.length > 0) {
    // Only prevent default if there is no text being pasted alongside or if the text is just the file name
    const pastedText = clipboardData.getData('text/plain');
    if (!pastedText || !pastedText.trim() || files.some(f => f.name === pastedText.trim())) {
      e.preventDefault();
    }
    processPastedFiles(files);
  }
}

function handleDragOver(e: DragEvent) {
  if (e.dataTransfer?.types?.includes('Files')) {
    e.preventDefault();
    isDraggingOver.value = true;
    if (dragTimer) clearTimeout(dragTimer);
  }
}

function handleDragLeave(_e?: DragEvent) {
  if (dragTimer) clearTimeout(dragTimer);
  dragTimer = setTimeout(() => {
    isDraggingOver.value = false;
  }, 100);
}

function handleDrop(e: DragEvent) {
  e.preventDefault();
  isDraggingOver.value = false;
  if (dragTimer) clearTimeout(dragTimer);

  if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
    const droppedFiles = Array.from(e.dataTransfer.files).filter(
      f => f.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp|pdf|doc|docx|xls|xlsx)$/i.test(f.name)
    );
    if (droppedFiles.length > 0) {
      processPastedFiles(droppedFiles);
    }
  }
}

const standardEmojis = [
  '😀', '😁', '😂', '🤣', '😃', '😄', '😅', '😆', '😉', '😊', '😋', '😎', '😍', '😘', '🥰', '😗', '😙', '😚', '🙂', '🤗',
  '🤩', '🤔', '🤨', '😐', '😑', '😶', '🙄', '😏', '😣', '😥', '😮', '🤐', '😯', '😪', '😫', '🥱', '😴', '😌', '😛', '😜',
  '😝', '🤤', '😒', '😓', '😔', '😕', '🙃', '🤑', '😲', '☹️', '🙁', '😖', '😞', '😟', '😤', '😢', '😭', '😦', '😧', '😨',
  '😩', '🤯', '😬', '😰', '😱', '😳', '🤪', '😵', '😡', '😠', '🤬', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '😇', '🥳', '🥺',
  '🤠', '🤡', '🤥', '🤫', '🤭', '🧐', '🤓', '😈', '👿', '👹', '👺', '💀', '👻', '👽', '👾', '🤖', '💩', '😺', '😸', '😹',
  '😻', '😼', '😽', '🙀', '😿', '😾', '🙈', '🙉', '🙊', '💋', '💌', '💘', '💝', '💖', '💗', '💓', '💞', '💕', '💟', '❣️',
  '💔', '❤️', '🧡', '💛', '💚', '💙', '💜', '🤎', '🖤', '🤍', '💯', '💢', '💥', '💫', '💦', '💨', '🕳️', '💣', '💬', '👁️‍🗨️',
  '🗨️', '🗯️', '💭', '💤', '👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤏', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕',
  '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦾', '🦿'
];

const insertEmoji = (emoji: string) => {
  inputText.value += emoji;
};

const stickersList = ref<any[]>([]);
const stickerSearchQuery = ref('like');
const loadingStickers = ref(false);

async function fetchStickers() {
  if (!props.conversation?.zaloAccount?.id) return;
  loadingStickers.value = true;
  try {
    const res = await api.get('/stickers', {
      params: {
        accountId: props.conversation.zaloAccount.id,
        keyword: stickerSearchQuery.value || 'like'
      }
    });
    stickersList.value = res.data;
  } catch (err) {
    console.error('Failed to fetch stickers:', err);
  } finally {
    loadingStickers.value = false;
  }
}

function onStickerMenuToggle(isOpen: boolean) {
  if (isOpen && stickersList.value.length === 0) {
    fetchStickers();
  }
}

function sendLikeEmoji() {
  emit('send', '👍', 'text', false, replyingToMessage.value?.id);
  replyingToMessage.value = null;
}

function handleRetry(msg: Message) {
  if (msg.contentType === 'image' || msg.pendingFile) {
    emit('retry-attachment', msg.id);
  } else {
    emit('retry-message', msg.id);
  }
}

function handleRestore(msg: Message) {
  if (msg.content) {
    inputText.value = msg.content;
  }
  emit('remove-optimistic-message', msg.id);
  syncSnack.value = { show: true, text: 'Đã khôi phục nội dung vào ô soạn thảo', color: 'info' };
}

async function handleSend() {
  if (!canSend.value) return;

  const isNoteReply = replyingToMessage.value?.isNote === true;
  const finalIsNote = isNoteMode.value || isNoteReply;
  const textToSend = inputText.value;
  const quoteReplyId = replyingToMessage.value?.id;

  // Reset quote reply state
  replyingToMessage.value = null;

  const attachmentsToSend = finalIsNote ? [] : [...pendingAttachments.value];
  pendingAttachments.value = [];
  inputText.value = '';

  // 1. Ưu tiên gửi tin nhắn văn bản trước và chờ hoàn tất
  if (textToSend.trim()) {
    try {
      if (props.sendFn) {
        await props.sendFn(textToSend, 'text', finalIsNote, quoteReplyId);
      } else {
        emit('send', textToSend, 'text', finalIsNote, quoteReplyId);
      }
    } catch (sendErr) {
      console.error('Failed to send text message:', sendErr);
    }

    // Nếu có cả tệp/ảnh đính kèm theo sau, tạm dừng ngắn để Zalo tiếp nhận và hiển thị tin nhắn chữ trước
    if (attachmentsToSend.length > 0) {
      await new Promise(resolve => setTimeout(resolve, 800));
    }
  }

  // 2. Gửi các tệp/hình ảnh đính kèm sau khi tin nhắn chữ đã gửi
  for (const att of attachmentsToSend) {
    try {
      // In bulk mode, if we already have a direct attachment URL (e.g. from quick messages), pass it directly without re-uploading
      if (props.isBulkMode && props.sendAttachmentFn) {
        if (att.file) {
          await props.sendAttachmentFn(att.file);
        } else if (att.url) {
          await props.sendAttachmentFn({
            name: att.name || (att.type === 'image' ? 'image.jpg' : 'file'),
            url: att.url,
            type: att.type
          } as any);
        }
        await new Promise(resolve => setTimeout(resolve, 300));
        continue;
      }

      let fileToSend: File | null = null;

      if (att.file) {
        fileToSend = att.file;
      } else if (att.url) {
        // Convert URL to File object so we use multipart upload
        // This avoids the backend trying to fetch URLs from inside Docker
        try {
          let fetchUrl = att.url;
          if (fetchUrl.includes('/uploads/')) {
            fetchUrl = '/uploads/' + fetchUrl.split('/uploads/')[1];
          }
          const response = await fetch(fetchUrl);
          const blob = await response.blob();
          const cleanName = att.name || 'file';
          const ext = cleanName.split('.').pop() || (att.type === 'image' ? 'jpg' : 'bin');
          const isImg = att.type === 'image' || isImageUrlPath(att.url || cleanName);
          const mimeType = blob.type || (isImg ? `image/${ext}` : 'application/octet-stream');
          fileToSend = new File([blob], cleanName, { type: mimeType });
        } catch (fetchErr) {
          console.error('Failed to fetch attachment URL for upload:', fetchErr);
          syncSnack.value = { show: true, text: `Không thể tải tệp: ${att.name}`, color: 'error' };
          continue;
        }
      }

      if (fileToSend) {
        if (props.sendAttachmentFn) {
          await props.sendAttachmentFn(fileToSend);
        } else {
          emit('send-attachment', fileToSend);
        }
        // Giãn cách giữa các lần gửi file liên tiếp để tránh nghẽn và đảm bảo thứ tự
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    } catch (err) {
      console.error('Failed to send attachment:', att.name, err);
      syncSnack.value = { show: true, text: `Gửi ${att.name} thất bại`, color: 'error' };
    }
    // Revoke blob URL
    if (att.preview && att.preview.startsWith('blob:')) {
      URL.revokeObjectURL(att.preview);
    }
  }
}
function sendSticker(sticker: any) {
  const payload = JSON.stringify(sticker);
  if (props.sendFn) {
    props.sendFn(payload, 'sticker');
  } else {
    emit('send', payload, 'sticker');
  }
}
function formatMessageTime(d: string) { return new Date(d).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); }

async function downloadFile(url: string, filename: string) {
  if (!url) return;
  let targetName = (filename || '').trim();
  syncSnack.value = { show: true, text: `Đang tải xuống ${targetName || 'tập tin'}...`, color: 'info' };
  try {
    let res;
    // Strip duplicate /api/v1 prefix if present so axios baseURL is not duplicated
    const cleanUrl = url.replace(/^\/?api\/v1\//, '/');
    if (cleanUrl.startsWith('/media/')) {
      res = await api.get(cleanUrl, { responseType: 'blob', timeout: 0 });
    } else {
      res = await api.get('/files/download', {
        params: { url, filename: targetName },
        responseType: 'blob',
        timeout: 0,
      });
    }

    let finalDownloadName = targetName;
    const disposition = res.headers?.['content-disposition'];
    if (disposition && disposition.includes('filename')) {
      const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      if (utf8Match && utf8Match[1]) {
        try { finalDownloadName = decodeURIComponent(utf8Match[1]); } catch {}
      } else {
        const standardMatch = disposition.match(/filename="?([^";]+)"?/i);
        if (standardMatch && standardMatch[1]) {
          finalDownloadName = standardMatch[1];
        }
      }
    }

    const mimeType = res.headers?.['content-type'] || 'application/octet-stream';
    const blobUrl = window.URL.createObjectURL(new Blob([res.data], { type: mimeType }));
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = finalDownloadName || 'file';
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(blobUrl);
    document.body.removeChild(a);

    const displayName = (finalDownloadName || targetName || '').trim();
    const downloadLabel = displayName
      ? (displayName.toLowerCase().startsWith('tập tin') ? `Tải xuống ${displayName}` : `Tải xuống Tập tin ${displayName}`)
      : 'Tải xuống tập tin';

    syncSnack.value = {
      show: true,
      text: downloadLabel,
      color: 'success',
    };
  } catch (err: any) {
    console.error('Download error:', err);
    let errText = err?.message || 'Lỗi kết nối tải file';
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text();
        const json = JSON.parse(text);
        if (json?.error) errText = json.error;
      } catch {}
    } else if (err?.response?.data?.error) {
      errText = err.response.data.error;
    }
    syncSnack.value = { show: true, text: `Tải xuống ${targetName || 'tập tin'} thất bại: ${errText}`, color: 'error' };
  }
}

/** Extract image URL following 3-Tier priority: Zalo CDN -> Máy chủ (VM) -> NAS */
const failedQuoteImages = ref<Record<string, boolean>>({});
const highlightedMsgId = ref<string | null>(null);
let highlightTimer: ReturnType<typeof setTimeout> | null = null;

function findQuotedTargetMessage(msg: Message | any): Message | undefined {
  const quoted = getQuotedMessage(msg);
  if (!quoted) return undefined;
  if (quoted.replyToId) {
    const byId = visibleMessages.value.find((m) => m.id === quoted.replyToId);
    if (byId) return byId;
  }
  if (quoted.zaloMsgId) {
    const targetZaloId = String(quoted.zaloMsgId);
    return visibleMessages.value.find((m) => m.zaloMsgId === targetZaloId);
  }
  return undefined;
}

function hasQuotedTarget(msg: Message | any): boolean {
  return Boolean(findQuotedTargetMessage(msg));
}

function scrollToQuotedMessage(msg: Message | any) {
  const target = findQuotedTargetMessage(msg);
  if (!target) return;
  const el = document.getElementById(`chat-msg-${target.id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  highlightedMsgId.value = target.id;
  if (highlightTimer) clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => {
    highlightedMsgId.value = null;
  }, 1500);
}

function extractQuoteImageInfo(rawContent: string, attach?: any): { imageUrl: string; fullImageUrl: string; caption: string | null } | null {
  const candidates: any[] = [];
  if (typeof rawContent === 'string' && rawContent.trim()) {
    const trimmed = rawContent.trim();
    if (trimmed.startsWith('{')) {
      try {
        candidates.push(JSON.parse(trimmed));
      } catch {}
    } else if (trimmed.startsWith('http') && isImageUrlPath(trimmed) && !isZaloFileUrl(trimmed)) {
      return { imageUrl: trimmed, fullImageUrl: trimmed, caption: null };
    }
  }
  if (attach) {
    if (typeof attach === 'string' && attach.trim().startsWith('{')) {
      try {
        candidates.push(JSON.parse(attach.trim()));
      } catch {}
    } else if (typeof attach === 'object') {
      candidates.push(attach);
    }
  }

  for (const p of candidates) {
    if (!p || typeof p !== 'object' || isVideoPayload(p)) continue;
    const href = typeof p.href === 'string' ? p.href : '';
    const hdUrl = typeof p.hdUrl === 'string' ? p.hdUrl : '';
    const url = typeof p.url === 'string' ? p.url : '';
    const thumb = typeof p.thumb === 'string' ? p.thumb : '';
    const bestFull = hdUrl || href || url || thumb;
    const bestThumb = thumb || href || hdUrl || url;
    if (!bestThumb || !bestThumb.startsWith('http') || isZaloFileUrl(bestThumb) || isZaloFileUrl(href)) continue;

    const looksLikeImage =
      isImageUrlPath(href) ||
      isImageUrlPath(hdUrl) ||
      isImageUrlPath(url) ||
      isImageUrlPath(thumb) ||
      (Boolean(thumb) && !p.title && (bestThumb.includes('zdn.vn') || href.includes('zdn.vn')));

    if (looksLikeImage) {
      const caption = getImageCaption({ content: JSON.stringify(p) } as Message);
      return { imageUrl: bestThumb, fullImageUrl: bestFull, caption };
    }
  }
  return null;
}

/** Lấy thông tin tin nhắn được trích dẫn (replyTo hoặc từ quote attachment) */
function getQuotedMessage(msg: Message | any) {
  if (!msg) return null;
  const replyTo = msg.replyTo;
  const qAtt = Array.isArray(msg.attachments) ? msg.attachments.find((a: any) => a && (a.quote || a.qmsg)) : null;
  const q = qAtt?.quote || qAtt;
  if (!replyTo && !(q && (q.msg || q.fromD || q.attach))) return null;

  const senderName = replyTo?.senderName || q?.fromD || 'Khách hàng';
  const rawContent = replyTo?.content ?? q?.msg ?? '';

  let imageUrl: string | null = null;
  let fullImageUrl: string | null = null;
  let displayContent = typeof rawContent === 'string' ? rawContent : '';

  if (replyTo && (replyTo.contentType === 'image' || Array.isArray(replyTo.attachments))) {
    const cdnUrl = getZaloCdnImageUrl(replyTo as any);
    const srvUrl = getServerImageUrl(replyTo as any);
    fullImageUrl = cdnUrl || srvUrl;
    imageUrl = fullImageUrl;
  }

  const parsedQuoteImg = extractQuoteImageInfo(displayContent, q?.attach);
  if (parsedQuoteImg) {
    imageUrl = imageUrl || parsedQuoteImg.imageUrl;
    fullImageUrl = fullImageUrl || parsedQuoteImg.fullImageUrl;
    displayContent = parsedQuoteImg.caption || '[Hình ảnh]';
  } else if (imageUrl) {
    const trimmed = displayContent.trim();
    if (!trimmed || trimmed.startsWith('{') || isImageUrlPath(trimmed)) {
      displayContent = (replyTo ? getImageCaption(replyTo as any) : null) || '[Hình ảnh]';
    }
  } else if (displayContent.trim().startsWith('{')) {
    try {
      const p = JSON.parse(displayContent.trim());
      if (p && typeof p === 'object' && (p.action === 'rtf' || replyTo?.contentType === 'rich')) {
        displayContent = p.title || p.description || displayContent;
      }
    } catch {}
  }

  return {
    senderName,
    content: displayContent,
    imageUrl,
    fullImageUrl,
    replyToId: replyTo?.id || msg.replyToId || null,
    zaloMsgId: q?.globalMsgId ?? q?.msgId ?? q?.cliMsgId ?? null,
  };
}

function getImageUrl(msg: Message): string | null {
  if (!msg || !msg.id) return null;
  if (isVideoMessage(msg) || isContactCardMessage(msg)) return null;
  if (isLinkMessage(msg) || isLinkPreviewMessage(msg)) return null;
  if (msg.contentType === 'file' || msg.contentType === 'document' || msg.contentType === 'link') return null;

  // Đã giải quyết URL trước đó (hoặc đã chuyển tầng khi fallback)
  if (imageDisplayUrls.value[msg.id]) {
    return imageDisplayUrls.value[msg.id];
  }

  // ── LỚP 1: LINK ZALO CDN (Tải trực tiếp từ Zalo CDN siêu tốc) ──
  const zaloUrl = getZaloCdnImageUrl(msg);
  if (zaloUrl) {
    return zaloUrl;
  }

  // ── LỚP 2: LINK MÁY CHỦ (VM) & LỚP 3: LINK NAS (Lưu trữ lâu dài) ──
  const serverUrl = getServerImageUrl(msg);
  if (serverUrl) {
    return serverUrl;
  }

  return null;
}

/** Extract image caption from JSON content */
function getImageCaption(msg: Message): string | null {
  if (isUndoSyncMessage(msg)) return null;
  if (!msg.content?.startsWith('{')) return null;
  try {
    const p = JSON.parse(msg.content);
    const genericWords = new Set(['hình ảnh', 'ảnh', 'image', 'photo', 'picture', 'photo message']);
    // Zalo usually puts the caption in description
    if (p.description && typeof p.description === 'string' && p.description.trim()) {
      const descTrim = p.description.trim();
      if (!genericWords.has(descTrim.toLowerCase())) return descTrim;
    }
    // Fallback to title if it doesn't look like a raw filename and not a generic placeholder
    if (p.title && typeof p.title === 'string' && !/\.(jpg|jpeg|png|webp|gif)$/i.test(p.title)) {
      const titleTrim = p.title.trim();
      if (!genericWords.has(titleTrim.toLowerCase())) return titleTrim;
    }
  } catch {}
  return null;
}

function isUndoSyncMessage(msg: Message): boolean {
  if (!msg.content || !msg.content.startsWith('{')) return false;
  try {
    const p = JSON.parse(msg.content);
    if (p.globalMsgId !== undefined && p.deleteMsg !== undefined) return true;
  } catch {}
  return false;
}

const visibleMessages = computed(() => {
  return (props.messages || []).filter((m) => !isUndoSyncMessage(m));
});

function shouldShowMessageDivider(idx: number): boolean {
  const msgs = visibleMessages.value;
  if (!msgs || idx < 0 || idx >= msgs.length) return false;
  const currMsg = msgs[idx];
  const prevMsg = idx > 0 ? msgs[idx - 1] : null;
  return shouldShowChatDivider(currMsg?.sentAt, prevMsg?.sentAt);
}

/** Check if message is a video (either contentType === 'video' or file with video extension) */
function isVideoMessage(msg: Message): boolean {
  if (msg.contentType === 'video') return true;
  if ((msg as any).fileInfo?.type === 'video') return true;
  const att = Array.isArray((msg as any).attachments) ? (msg as any).attachments[0] : null;
  if (att?.type === 'video') return true;
  const directUrl = (msg as any).mediaUrl || (msg as any).fileInfo?.url || (typeof att === 'string' ? att : att?.url) || '';
  if (directUrl && /\.(mp4|mov|webm|avi|mkv|3gp|m4v|ogv)$/i.test(directUrl.split('?')[0])) return true;
  if (isVideoPayload(msg.content)) return true;
  const parsed = getParsedContent(msg);
  if (parsed) {
    if (isVideoPayload(parsed)) return true;
    let ext = '';
    try {
      const params = typeof parsed.params === 'string' ? JSON.parse(parsed.params) : parsed.params;
      if (params?.video_width || params?.video_original_width || params?.video_height) {
        return true;
      }
      ext = (params?.fileExt || '').toLowerCase();
    } catch {}
    if (!ext && parsed.title) {
      ext = (parsed.title.split('.').pop() || '').toLowerCase();
    }
    if (['mp4', 'mov', 'webm', 'avi', 'mkv', '3gp', 'm4v', 'ogv'].includes(ext)) {
      return true;
    }
    if (parsed.href && (parsed.href.includes('/video-') || parsed.href.includes('.mp4') || parsed.href.includes('.mov') || parsed.href.includes('dlmd.me'))) {
      return true;
    }
  }
  return false;
}

export interface ChatFileInfo {
  name: string;
  size: string;
  href: string;
  ext: string;
  tier?: 'vm' | 'nas' | 'zalo';
  rawBytes?: number;
}

const fileMetaCache = ref<Record<string, { fileName?: string; sizeBytes?: number; tier?: 'vm' | 'nas' | 'zalo'; mimeType?: string }>>({});
const pendingMetaUrls = new Set<string>();

async function fetchFileMetadata(url: string) {
  if (!url || pendingMetaUrls.has(url) || fileMetaCache.value[url]) return;
  pendingMetaUrls.add(url);
  try {
    const res = await api.get('/files/resolve-info', { params: { url } });
    if (res.data) {
      fileMetaCache.value[url] = {
        fileName: res.data.fileName,
        sizeBytes: res.data.sizeBytes,
        tier: res.data.tier,
        mimeType: res.data.mimeType,
      };
    }
  } catch {}
}

/** Extract file info from message (PDF, docs, Zalo dlfl links, etc.) */
function getFileInfo(msg: Message): ChatFileInfo | null {
  if (isVideoMessage(msg)) return null;
  if (getImageUrl(msg)) return null;
  if (isCallMessage(msg)) return null;
  if (msg.contentType === 'call' || msg.contentType === 'rich') return null;
  if (isReminderMessage(msg)) return null;
  if (isBankCardMessage(msg)) return null;
  if (isContactCardMessage(msg)) return null;

  let title = '';
  let href = '';
  let bytes = 0;
  let ext = '';
  let rawUrl = '';
  let storageTier: 'vm' | 'nas' | 'zalo' | undefined = undefined;

  // 1. Direct plain link (e.g. https://fg41.dlfl.vn/...)
  if (typeof msg.content === 'string' && msg.content.trim().startsWith('http') && isZaloFileUrl(msg.content)) {
    rawUrl = msg.content.trim();
  }

  // 2. Try parsing JSON content first (contains rich info: title, params.fileSize, params.fileExt)
  if (msg.content?.startsWith('{')) {
    try {
      const p = JSON.parse(msg.content);
      if (
        p.action === 'rtf' ||
        p.title === 'sendBubbleMessage' ||
        p.action?.includes('call') ||
        p.action === 'recommened.calltime' ||
        (p.description && typeof p.description === 'string' && p.description.toLowerCase().includes('cuộc gọi'))
      ) {
        return null;
      }
      const params = typeof p.params === 'string' ? JSON.parse(p.params) : p.params;
      const candidateTitle = p.title || p.name || p.fileName || params?.fileName || params?.title || '';
      if (candidateTitle && candidateTitle !== 'sendBubbleMessage' && !candidateTitle.includes('":') && !candidateTitle.includes('{') && !candidateTitle.includes('}')) {
        title = candidateTitle.trim();
      }
      const candidateHref = p.href || p.url || p.downloadUrl || p.hdUrl || '';
      if (typeof candidateHref === 'string' && candidateHref.startsWith('http')) {
        href = candidateHref;
        if (!rawUrl && isZaloFileUrl(candidateHref)) rawUrl = candidateHref;
      }
      ext = (params?.fileExt || (title.includes('.') ? title.split('.').pop() : '') || '').toLowerCase();
      bytes = parseInt(params?.fileSize || p.size || p.fileSize || '0') || 0;
    } catch {}
  }

  // 3. Check attachments or fileInfo (safely search for item with url or localKey)
  const attList = Array.isArray((msg as any).attachments) ? (msg as any).attachments : [];
  const attIndex = attList.findIndex((a: any) => a && typeof a === 'object' && (a.localKey || a.url || a.href));
  const att = attIndex !== -1 ? attList[attIndex] : ((msg as any).fileInfo || attList[0]);
  if (att && typeof att === 'object') {
    if (att.localKey && msg.id) {
      const token = localStorage.getItem('token') || '';
      href = `/api/v1/media/messages/${msg.id}/attachment/${attIndex}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
      storageTier = 'vm';
    } else {
      if (!href) href = att.url || att.href || (msg as any).mediaUrl || '';
    }
    if (!rawUrl && typeof att.originalUrl === 'string' && att.originalUrl.startsWith('http')) {
      rawUrl = att.originalUrl;
    }
    if (!rawUrl && typeof att.url === 'string' && att.url.startsWith('http') && isZaloFileUrl(att.url)) {
      rawUrl = att.url;
    }
    if (!title) {
      const candidateAttTitle = att.title || att.fileName || att.name || '';
      if (candidateAttTitle && !candidateAttTitle.includes('":') && !candidateAttTitle.includes('{') && !candidateAttTitle.includes('}')) {
        title = candidateAttTitle.trim();
      }
    }
    if (!bytes) bytes = parseInt(att.size || att.fileSize || att.sizeBytes || '0') || 0;
  }

  if (!href && rawUrl) {
    if (msg.id) {
      const token = localStorage.getItem('token') || '';
      href = `/api/v1/media/messages/${msg.id}/attachment/0${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    } else {
      href = rawUrl;
    }
  }

  if (!href && (msg as any).mediaUrl) {
    href = (msg as any).mediaUrl;
  }

  if (title === 'sendBubbleMessage') return null;

  const isDoc =
    msg.contentType === 'file' ||
    msg.contentType === 'document' ||
    Boolean(href && isZaloFileUrl(href)) ||
    Boolean(rawUrl && isZaloFileUrl(rawUrl));

  if (!isDoc && !href && !title) return null;

  // Check reactive cache for resolved metadata
  const cacheKey = rawUrl || href;
  if (cacheKey && fileMetaCache.value[cacheKey]) {
    const cached = fileMetaCache.value[cacheKey];
    if (cached.fileName && !cached.fileName.includes('":') && !cached.fileName.includes('{') && (!title || title.startsWith('attachment_') || title.startsWith('Tài liệu') || title === 'Tập tin')) {
      title = cached.fileName;
    }
    if (cached.sizeBytes && !bytes) {
      bytes = cached.sizeBytes;
    }
    if (cached.tier) {
      storageTier = cached.tier;
    }
  } else if (rawUrl) {
    fetchFileMetadata(rawUrl);
  }

  if (href || title || rawUrl) {
    if (!ext) {
      const hrefExt = (title || rawUrl || href).split('?')[0].split('.').pop()?.toLowerCase() || '';
      ext = (title.includes('.') ? title.split('.').pop()?.toLowerCase() : '') || (hrefExt.length <= 5 && hrefExt.length >= 2 ? hrefExt : '') || 'file';
    }

    let finalName = title.trim();

    // If title has json artifacts or is empty or pure numeric id, provide clean descriptive name
    if (!finalName || finalName.includes('":') || finalName.includes('{') || finalName.includes('}') || finalName.includes('"') || /^\d{12,}$/.test(finalName)) {
      if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
        finalName = 'Bảng tính Excel';
      } else if (ext === 'docx' || ext === 'doc') {
        finalName = 'Tài liệu Word';
      } else if (ext === 'pdf') {
        finalName = 'Tài liệu PDF';
      } else if (ext === 'pptx' || ext === 'ppt') {
        finalName = 'Bản thuyết trình';
      } else if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
        finalName = 'Tệp nén';
      } else {
        finalName = 'Tập tin đính kèm';
      }
    }

    if (ext && ext !== 'file' && !finalName.toLowerCase().endsWith(`.${ext}`)) {
      finalName = `${finalName}.${ext}`;
    }

    const sizeStr = bytes > 1048576
      ? `${(bytes / 1048576).toFixed(1)} MB`
      : (bytes > 0 ? `${Math.round(bytes / 1024)} KB` : 'Tập tin');

    return {
      name: finalName,
      size: sizeStr,
      href: href || rawUrl,
      ext: ext.toLowerCase(),
      tier: storageTier,
      rawBytes: bytes,
    };
  }
  return null;
}

function getFileBadgeText(name: string = '', ext: string = ''): string {
  const finalExt = (ext || name.split('.').pop() || '').toLowerCase();
  if (['xls', 'xlsx', 'csv'].includes(finalExt)) return 'XLSX';
  if (['doc', 'docx'].includes(finalExt)) return 'DOCX';
  if (['pdf'].includes(finalExt)) return 'PDF';
  if (['ppt', 'pptx'].includes(finalExt)) return 'PPT';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(finalExt)) return 'ZIP';
  if (['mp3', 'wav', 'ogg', 'm4a'].includes(finalExt)) return 'AUDIO';
  if (['mp4', 'mov', 'webm'].includes(finalExt)) return 'VIDEO';
  return (finalExt && finalExt !== 'file' ? finalExt.slice(0, 4).toUpperCase() : 'FILE');
}

function getFileTheme(name: string = '', ext: string = ''): { bg: string; color: string; icon: string; badgeBg: string; badgeColor: string } {
  const finalExt = (ext || name.split('.').pop() || '').toLowerCase();
  if (['pdf'].includes(finalExt)) {
    return {
      bg: '#fee2e2',
      color: '#dc2626',
      icon: 'lucide-file-text',
      badgeBg: '#dc2626',
      badgeColor: '#ffffff',
    };
  }
  if (['xls', 'xlsx', 'csv'].includes(finalExt)) {
    return {
      bg: '#dcfce7',
      color: '#16a34a',
      icon: 'lucide-sheet',
      badgeBg: '#16a34a',
      badgeColor: '#ffffff',
    };
  }
  if (['doc', 'docx'].includes(finalExt)) {
    return {
      bg: '#dbeafe',
      color: '#2563eb',
      icon: 'lucide-file-text',
      badgeBg: '#2563eb',
      badgeColor: '#ffffff',
    };
  }
  if (['ppt', 'pptx'].includes(finalExt)) {
    return {
      bg: '#ffedd5',
      color: '#ea580c',
      icon: 'lucide-presentation',
      badgeBg: '#ea580c',
      badgeColor: '#ffffff',
    };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(finalExt)) {
    return {
      bg: '#fef3c7',
      color: '#d97706',
      icon: 'lucide-archive',
      badgeBg: '#d97706',
      badgeColor: '#ffffff',
    };
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac'].includes(finalExt)) {
    return {
      bg: '#f3e8ff',
      color: '#9333ea',
      icon: 'lucide-music',
      badgeBg: '#9333ea',
      badgeColor: '#ffffff',
    };
  }
  if (['mp4', 'mov', 'webm', 'avi', 'mkv'].includes(finalExt)) {
    return {
      bg: '#cffafe',
      color: '#0891b2',
      icon: 'lucide-video',
      badgeBg: '#0891b2',
      badgeColor: '#ffffff',
    };
  }
  return {
    bg: '#f1f5f9',
    color: '#64748b',
    icon: 'lucide-file',
    badgeBg: '#64748b',
    badgeColor: '#ffffff',
  };
}

/** Rút gọn tên file nếu quá dài và giữ lại phần mở rộng (...ext) */
function truncateFileName(name: string = '', maxLen: number = 26): string {
  if (!name || name.length <= maxLen) return name;
  const lastDot = name.lastIndexOf('.');
  if (lastDot > 0 && lastDot > name.length - 8) {
    const ext = name.slice(lastDot);
    const baseLen = maxLen - ext.length - 3;
    if (baseLen >= 3) {
      return `${name.slice(0, baseLen)}...${ext}`;
    }
  }
  return `${name.slice(0, Math.max(3, maxLen - 3))}...`;
}

interface BankCardData {
  bankName: string;
  bankNum: string;
  bankBin?: string;
  qrUrl?: string;
  bgUrl?: string;
  logoUrl?: string;
  dataUrl?: string;
  loading?: boolean;
}

const bankCardCache = ref<Record<string, BankCardData>>({});
const bankCardFetching = new Set<string>();
const copiedBankNum = ref<string | null>(null);

function isBankCardMessage(msg: Message | any): boolean {
  if (!msg) return false;
  if (msg.contentType === 'bank_card') return true;
  if (!msg.content) return false;
  if (typeof msg.content === 'string') {
    return msg.content.includes('zinstant.bankcard') || msg.content.includes('templateId=11845');
  }
  return false;
}

function copyBankNumber(num: string) {
  if (!num) return;
  const clean = num.replace(/\s+/g, '');
  navigator.clipboard?.writeText(clean);
  copiedBankNum.value = num;
  setTimeout(() => {
    if (copiedBankNum.value === num) {
      copiedBankNum.value = null;
    }
  }, 2000);
}

export interface ContactCardData {
  name: string;
  phone: string;
  avatarUrl?: string;
  caption?: string;
  qrCodeUrl?: string;
  contactUid?: string;
}

const copiedPhone = ref<string | null>(null);
const failedContactQr = ref<Record<string, boolean>>({});
const failedContactAvatar = ref<Record<string, boolean>>({});

function getContactCardData(msg: Message | any): ContactCardData | null {
  if (!msg?.content) return null;
  let parsed = msg.content;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return null;
    }
  }
  if (typeof parsed !== 'object' || parsed === null) return null;

  // Disqualify web link shares, grab links, calls, profile events (birthday/new friend greetings), bank cards
  if (
    parsed.action === 'recommened.link' ||
    parsed.action === 'recommended.link' ||
    parsed.action === 'show.profile' ||
    parsed.action === 'msginfo.actionlist' ||
    parsed.action === 'zinstant.bankcard' ||
    parsed.action?.includes('call') ||
    parsed.action === 'recommened.calltime' ||
    parsed.action === 'recommened.misscall'
  ) {
    return null;
  }

  // Parse inner description if it is a JSON string (standard in Zalo contact shares)
  let descObj: any = null;
  if (typeof parsed.description === 'string' && parsed.description.trim().startsWith('{')) {
    try {
      descObj = JSON.parse(parsed.description);
    } catch {}
  } else if (typeof parsed.description === 'object' && parsed.description !== null) {
    descObj = parsed.description;
  }

  // 1. Phone number
  let phone = '';
  if (descObj?.phone) phone = String(descObj.phone).trim();
  else if (descObj?.phoneNumber) phone = String(descObj.phoneNumber).trim();
  else if (parsed.phone) phone = String(parsed.phone).trim();
  else if (parsed.phoneNumber) phone = String(parsed.phoneNumber).trim();
  else if (typeof parsed.description === 'string' && !parsed.description.includes('http')) {
    const m = parsed.description.match(/(0\d{9,10}|\+84\d{9,10})/);
    if (m) phone = m[1];
  }

  // 2. Name
  let name = '';
  if (parsed.title && !parsed.title.startsWith('http') && !parsed.title.startsWith('{')) {
    name = String(parsed.title).trim();
  } else if (parsed.name) {
    name = String(parsed.name).trim();
  } else if (descObj?.name) {
    name = String(descObj.name).trim();
  } else if (descObj?.caption && descObj.caption !== phone) {
    name = String(descObj.caption).trim();
  } else if (parsed.caption && parsed.caption !== phone) {
    name = String(parsed.caption).trim();
  }

  // 3. Avatar URL
  let avatarUrl = '';
  if (parsed.thumb && !parsed.thumb.includes('ecard_newfriend') && !parsed.thumb.includes('ecardsn')) {
    avatarUrl = parsed.thumb;
  } else if (parsed.avatar || parsed.avatarUrl) {
    avatarUrl = parsed.avatar || parsed.avatarUrl;
  } else if (descObj?.thumb || descObj?.avatar || descObj?.avatarUrl) {
    avatarUrl = descObj.thumb || descObj.avatar || descObj.avatarUrl;
  } else if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
    avatarUrl = msg.attachments[0].thumbUrl || msg.attachments[0].url || '';
  }

  // 4. QR Code URL
  let qrCodeUrl = descObj?.qrCodeUrl || parsed.qrCodeUrl || '';

  // 5. Contact UID
  let contactUid = '';
  if (typeof parsed.params === 'string' && !parsed.params.startsWith('{')) {
    contactUid = parsed.params.trim();
  } else if (descObj?.gUid || descObj?.uid) {
    contactUid = String(descObj.gUid || descObj.uid).trim();
  } else if (parsed.uid) {
    contactUid = String(parsed.uid).trim();
  }

  // 6. Caption
  const caption = (descObj?.caption || parsed.caption || '') !== phone ? (descObj?.caption || parsed.caption) : '';

  const isCard =
    parsed.action === 'recommened.user' ||
    parsed.action === 'recommended.user' ||
    Boolean(descObj?.phone || descObj?.qrCodeUrl) ||
    Boolean(qrCodeUrl && (phone || name || contactUid)) ||
    Boolean(phone && (contactUid || (name && !name.startsWith('http'))));

  if (!isCard) return null;

  return {
    name: name || (phone ? `Liên hệ ${phone}` : 'Danh thiếp Zalo'),
    phone,
    avatarUrl,
    caption,
    qrCodeUrl,
    contactUid,
  };
}

function isContactCardMessage(msg: Message | any): boolean {
  if (!msg) return false;
  return getContactCardData(msg) !== null;
}

function copyPhoneNumber(phone: string) {
  if (!phone) return;
  const clean = phone.replace(/\s+/g, '');
  navigator.clipboard?.writeText(clean);
  copiedPhone.value = phone;
  syncSnack.value = { show: true, text: `Đã sao chép số điện thoại: ${phone}`, color: 'success' };
  setTimeout(() => {
    if (copiedPhone.value === phone) {
      copiedPhone.value = null;
    }
  }, 2500);
}

function formatBankNumber(num?: string): string {
  if (!num) return '';
  const clean = num.replace(/\s+/g, '');
  return clean.replace(/(\d{4})(?=\d)/g, '$1 ');
}

async function loadBankCardDetails(msgId: string, content: string) {
  if (bankCardCache.value[msgId] && !bankCardCache.value[msgId].loading) return;
  if (bankCardFetching.has(msgId)) return;
  bankCardFetching.add(msgId);

  let dataUrl = '';
  let fallbackName = 'Tài khoản ngân hàng';
  try {
    const p = typeof content === 'string' ? JSON.parse(content) : content;
    let params = p.params;
    if (typeof params === 'string') {
      try { params = JSON.parse(params); } catch {}
    }
    dataUrl = params?.pcItem?.data_url || params?.item?.data_url || params?.bubbleItem?.data_url || '';
  } catch {}

  bankCardCache.value[msgId] = {
    bankName: fallbackName,
    bankNum: '',
    loading: !!dataUrl,
    dataUrl
  };

  if (!dataUrl) {
    bankCardFetching.delete(msgId);
    return;
  }

  try {
    const res = await fetch(dataUrl);
    if (!res.ok) throw new Error('Failed to fetch bankcard template');
    const t = await res.text();

    const bankNameMatch = t.match(/class=\"normal_text[^\"]*\">([^<]+)<\/p>/) || t.match(/\"bankName\":\\\"([^\\\"]+)\\\"/);
    const bankNumMatch = t.match(/class=\"number_text[^\"]*\">([0-9\s]+)<\/p>/) || t.match(/\"bankNum\":\\\"([0-9\s]+)\\\"/);
    const qrMatch = t.match(/content:\s*url\((https:\/\/group-qr\.zdn\.vn\/[^\)]+)\)/);
    const bgMatch = t.match(/url\((https:\/\/res-zalo\.zadn\.vn\/upload\/media\/[^\)]+_BG_[^\)]+)\)/);
    const logoMatch = t.match(/content:\s*url\((https:\/\/res-zalo\.zadn\.vn\/upload\/media\/[^\)]+_LOGO_[^\)]+)\)/);
    const binMatch = t.match(/id=\"bank_bin\">([0-9]+)<\/p>/);

    const bName = bankNameMatch ? bankNameMatch[1].trim() : fallbackName;
    const bNum = bankNumMatch ? bankNumMatch[1].trim() : '';
    const bBin = binMatch ? binMatch[1].trim() : '';

    let qrUrl = qrMatch ? qrMatch[1] : undefined;
    if (!qrUrl && bNum) {
      qrUrl = `https://img.vietqr.io/image/${bBin || 'MB'}-${bNum}-compact2.png`;
    }

    bankCardCache.value[msgId] = {
      bankName: bName,
      bankNum: bNum,
      bankBin: bBin,
      qrUrl,
      bgUrl: bgMatch ? bgMatch[1] : undefined,
      logoUrl: logoMatch ? logoMatch[1] : undefined,
      dataUrl,
      loading: false
    };
  } catch (err) {
    console.warn('[BankCard] Error loading card details:', err);
    bankCardCache.value[msgId] = {
      ...bankCardCache.value[msgId],
      loading: false
    };
  } finally {
    bankCardFetching.delete(msgId);
  }
}

function getBankCardData(msg: Message | any): BankCardData {
  const id = msg.id || 'temp_' + (msg.sentAt || Date.now());
  if (!bankCardCache.value[id]) {
    loadBankCardDetails(id, msg.content || '');
    return {
      bankName: 'Tài khoản ngân hàng',
      bankNum: '',
      loading: true
    };
  }
  return bankCardCache.value[id];
}

function getBankCardSurfaceStyle(msg: Message | any) {
  const data = getBankCardData(msg);
  if (data?.bgUrl) {
    return {
      backgroundImage: `url(${data.bgUrl})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center'
    };
  }
  return {
    background: 'linear-gradient(135deg, #0e1e40 0%, #173b80 50%, #0052cc 100%)'
  };
}

function isTransparentBubble(msg: Message): boolean {
  if (msg.isDeleted || isUndoSyncMessage(msg)) return false;
  if (getImageUrl(msg) && getImageCaption(msg)) return false;
  return Boolean(
    msg.contentType === 'sticker' ||
    msg.contentType === 'gif' ||
    getImageUrl(msg) ||
    isVideoMessage(msg) ||
    isBankCardMessage(msg) ||
    isContactCardMessage(msg)
  );
}

function parseDisplayContentHtml(content: string | null): string {
  if (!content) return '';
  let text = content;
  if (content.startsWith('{')) {
    try {
      const p = JSON.parse(content);
      if (p.action?.includes('call') || p.action === 'recommened.calltime' || isCallMessage({ content })) {
        const info = getCallInfo({ content });
        return `${info.title}${info.subtitle ? ` (${info.subtitle})` : ''}`;
      }
      if (p.action === 'zinstant.bankcard' || (typeof p.action === 'string' && p.action.includes('bankcard')) || isBankCardMessage({ content })) {
        return '💳 [Tài khoản ngân hàng]';
      }
      if (isContactCardMessage({ content })) {
        const d = getContactCardData({ content });
        return `📇 [Danh thiếp] ${d?.name || d?.phone || 'Liên hệ'}`;
      }
      if (p.title && p.title !== 'sendBubbleMessage' && p.href) text = `🔗 ${p.title}`;
      else if (p.title && p.title !== 'sendBubbleMessage') text = p.title;
      else if (p.description && p.description !== 'Cuộc gọi') text = p.description;
      else if (p.href) text = `🔗 ${p.href}`;
    } catch {
      text = content;
    }
  }

  // Escape HTML entities to prevent XSS
  let escapedText = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

  // Collect all known mention candidate names (CRM users, group members, contact, all/tất cả)
  const candidateNames = new Set<string>();
  candidateNames.add('All');
  candidateNames.add('all');
  candidateNames.add('Tất cả');
  candidateNames.add('tất cả');

  if (usersList.value && usersList.value.length > 0) {
    for (const u of usersList.value) {
      if (u.fullName) candidateNames.add(u.fullName.trim());
      if (u.email) candidateNames.add(u.email.trim());
    }
  }

  if (mentionCandidates.value && mentionCandidates.value.length > 0) {
    for (const c of mentionCandidates.value) {
      if (c.name) candidateNames.add(c.name.trim());
    }
  }

  if (props.conversation?.contact?.fullName) {
    candidateNames.add(props.conversation.contact.fullName.trim());
  }

  if (props.messages && props.messages.length > 0) {
    for (const m of props.messages) {
      if (m.senderName) candidateNames.add(m.senderName.trim());
    }
  }

  // Sort candidate names by length descending so longer names match first
  const sortedNames = Array.from(candidateNames)
    .filter((name) => name.length > 0)
    .sort((a, b) => b.length - a.length);

  for (const name of sortedNames) {
    const escapedName = name.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(?<=^|\\s)@${escapedName}(?=\\s|$|[.,!?:;])`, 'gi');
    escapedText = escapedText.replace(regex, (match) => {
      return `<span class="mention-tag" style="color: #0068ff !important; font-weight: bold; cursor: pointer;">${match}</span>`;
    });
  }

  // Fallback 1: Multi-word TitleCase proper names (e.g. @Hoàng Minh, @Trần Văn A)
  escapedText = escapedText.replace(/(?<=^|\s)@(\p{Lu}[\p{Ll}\p{Lu}\d_\-]*(?:\s+\p{Lu}[\p{Ll}\p{Lu}\d_\-]*){1,4})(?=$|\s|[.,!?:;])/gu, (match) => {
    if (match.includes('<span')) return match;
    return `<span class="mention-tag" style="color: #0068ff !important; font-weight: bold; cursor: pointer;">${match}</span>`;
  });

  // Fallback 2: Single-word mentions (e.g. @all, @username, @minh)
  escapedText = escapedText.replace(/(?<=^|\s)@([\p{L}\d_\-]+)(?=$|\s|[.,!?:;])/gu, (match) => {
    if (match.includes('<span')) return match;
    return `<span class="mention-tag" style="color: #0068ff !important; font-weight: bold; cursor: pointer;">${match}</span>`;
  });

  // Auto-link plain URLs in text messages
  escapedText = escapedText.replace(/(https?:\/\/[^\s<>"']+)/gi, (match) => {
    return `<a href="${match}" target="_blank" rel="noopener noreferrer" class="message-inline-link" style="color: #0068ff; text-decoration: underline; word-break: break-all; overflow-wrap: anywhere;" onclick="event.stopPropagation()">${match}</a>`;
  });

  return escapedText;
}

function isReminderMessage(msg: Message): boolean {
  if (!msg.content) return false;
  try { const p = JSON.parse(msg.content); return p.action === 'msginfo.actionlist'; } catch { return false; }
}

function getReminderTitle(msg: Message): string {
  try { return JSON.parse(msg.content!).title || ''; } catch { return msg.content || ''; }
}

function getReminderTime(msg: Message): string | null {
  try {
    const p = JSON.parse(msg.content!);
    const params = typeof p.params === 'string' ? JSON.parse(p.params) : p.params;
    for (const h of (params?.highLightsV2 || [])) {
      if (h.ts > 1e12) return new Date(h.ts).toLocaleString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
  } catch {}
  return null;
}

/** Helper to parse JSON content */
function getParsedContent(msg: Message): any {
  if (!msg.content?.startsWith('{')) return null;
  try { return JSON.parse(msg.content); } catch { return null; }
}

/** Extract sticker image URL from message content - handles various formats */
function getStickerUrl(msg: Message): string | null {
  const parsed = getParsedContent(msg);
  if (!parsed) return null;
  // Prefer direct URL fields from getStickersDetail response (WebP for animations)
  if (parsed.stickerWebpUrl) return parsed.stickerWebpUrl;
  if (parsed.stickerUrl) return parsed.stickerUrl;
  if (parsed.url) return parsed.url;
  // Nested spriteUrl or url in sticker data
  if (parsed.spriteUrl) return parsed.spriteUrl;
  // href fallback
  if (parsed.href) return parsed.href;
  // If content has an 'id' field, try to build Zalo sticker URL
  // Zalo CDN format: https://zalo-api.zadn.vn/api/emoticon/sticker/webpc/<id>
  if (parsed.id) {
    return `https://zalo-api.zadn.vn/api/emoticon/sticker/webpc/${parsed.id}`;
  }
  return null;
}

/** Extract video URL from message content */
function getVideoUrl(msg: Message): string | null {
  // 1. Check attachments for local storage or remote URL
  const attList = Array.isArray((msg as any).attachments) ? (msg as any).attachments : [];
  const attIndex = attList.findIndex((a: any) =>
    a && typeof a === 'object' && (a.localKey || a.url || a.href || a.type === 'video' || /\.(mp4|mov|webm|avi|mkv|3gp|m4v|ogv)$/i.test((a.url || a.href || '').split('?')[0]))
  );
  const att = attIndex !== -1 ? attList[attIndex] : ((msg as any).fileInfo || attList[0]);

  // If localKey exists on attachment, serve via local backend proxy
  if (att?.localKey && msg.id) {
    const token = localStorage.getItem('token') || '';
    return `/api/v1/media/messages/${msg.id}/attachment/${attIndex}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  }

  let rawUrl: string | null = null;
  const candidate = (msg as any).mediaUrl || (msg as any).fileInfo?.url || (typeof att === 'string' ? att : (att?.url || att?.href));
  if (candidate && (candidate.startsWith('http') || candidate.startsWith('/'))) {
    rawUrl = candidate;
  } else if (msg.content?.startsWith('http') || msg.content?.startsWith('/')) {
    rawUrl = msg.content;
  } else {
    const parsed = getParsedContent(msg);
    if (parsed) {
      rawUrl = parsed.href || parsed.url || parsed.hdUrl || parsed.sdUrl || parsed.normalUrl || null;
    }
  }

  if (!rawUrl) return null;

  // If URL is from Zalo File CDN (zfcloud.zdn.vn which sends application/octet-stream),
  // route through streaming proxy with Content-Type: video/mp4
  if (rawUrl.includes('zfcloud.zdn.vn') || rawUrl.includes('zdn.vn')) {
    const token = localStorage.getItem('token') || '';
    return `/api/v1/files/stream?url=${encodeURIComponent(rawUrl)}&type=video/mp4&token=${encodeURIComponent(token)}`;
  }

  return rawUrl;
}

/** Sync Zalo reminder to CRM appointments via API */
async function syncAppointment(msg: Message) {
  if (!props.conversation?.contact?.id) { syncSnack.value = { show: true, text: 'Không có thông tin khách hàng', color: 'error' }; return; }
  try {
    const p = JSON.parse(msg.content!);
    const params = typeof p.params === 'string' ? JSON.parse(p.params) : p.params;
    let appointmentDate: string | null = null;
    for (const h of (params?.highLightsV2 || [])) {
      if (h.ts > 1e12) { appointmentDate = new Date(h.ts).toISOString(); break; }
    }
    if (!appointmentDate) { syncSnack.value = { show: true, text: 'Không tìm thấy thời gian hẹn', color: 'warning' }; return; }
    await api.post('/appointments', {
      contactId: props.conversation.contact.id,
      appointmentDate,
      appointmentTime: new Date(appointmentDate).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      type: 'tai_kham',
      notes: `[Zalo] ${p.title || ''}`,
    });
    syncSnack.value = { show: true, text: 'Đã đồng bộ lịch hẹn thành công!', color: 'success' };
  } catch (err: any) {
    syncSnack.value = { show: true, text: err.response?.data?.error || 'Đồng bộ thất bại', color: 'error' };
  }
}

let isNearBottom = true;

function onScroll() {
  if (!messagesContainer.value) return;
  const { scrollTop, scrollHeight, clientHeight } = messagesContainer.value;
  isNearBottom = scrollHeight - scrollTop - clientHeight < 120;

  // Trigger infinite scroll up if near top
  if (scrollTop < 40 && props.hasMore && !props.loadingMore && !props.loading) {
    const oldScrollHeight = scrollHeight;
    emit('load-more');
    nextTick(() => {
      if (messagesContainer.value) {
        const newScrollHeight = messagesContainer.value.scrollHeight;
        messagesContainer.value.scrollTop = newScrollHeight - oldScrollHeight;
      }
    });
  }
}

function scrollToBottom(force = false) {
  nextTick(() => {
    if (!messagesContainer.value) return;
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight;
    if (force) isNearBottom = true;
  });
}

function scrollNewestWithRetries() {
  scrollToBottom(true);
  setTimeout(() => scrollToBottom(true), 50);
  setTimeout(() => scrollToBottom(true), 150);
  setTimeout(() => scrollToBottom(true), 350);
  setTimeout(() => scrollToBottom(true), 600);
}

onMounted(() => {
  scrollNewestWithRetries();
});

// Scroll to bottom on initial conversation load or when sending/receiving new message at bottom
watch(() => props.conversation?.id, () => {
  scrollNewestWithRetries();
});

watch(() => props.loading, (loading, prev) => {
  if (prev && !loading) {
    scrollNewestWithRetries();
  }
});

watch(() => props.messages.length, async (newLen, oldLen) => {
  await nextTick();
  if (!messagesContainer.value) return;
  // In readonly preview mode or initial load, always jump to the newest message
  if (props.readonly || oldLen === 0 || (isNearBottom && newLen > (oldLen || 0))) {
    scrollNewestWithRetries();
  }
});
</script>

<style scoped>
.message-bubble { box-shadow: none; }
.recalled-message { padding: 2px 0; }
.recalled-content {
  border-left: 2px dashed rgba(245, 158, 11, 0.6);
  padding-left: 8px;
  margin-top: 2px;
}
.reminder-card {
  padding: 8px 12px;
  border-left: 3px solid var(--color-graphite);
  border-radius: var(--radius-inputs);
  background: var(--color-soft-stone);
}
.file-card-modern {
  display: flex;
  align-items: center;
  padding: 10px 14px;
  border-radius: 12px;
  background: var(--color-soft-stone, #f8fafc);
  border: 1px solid rgba(0, 0, 0, 0.08);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  max-width: 380px;
  min-width: 260px;
  box-sizing: border-box;
  gap: 12px;
}
.file-card-clickable {
  cursor: pointer;
  user-select: none;
}
.file-card-clickable:hover {
  background: rgba(0, 104, 255, 0.06);
  border-color: rgba(0, 104, 255, 0.3);
  box-shadow: 0 4px 12px rgba(0, 104, 255, 0.08);
  transform: translateY(-1px);
}
.file-icon-box {
  position: relative;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}
.file-badge-ext {
  position: absolute;
  bottom: -3px;
  right: -3px;
  font-size: 8.5px;
  font-weight: 700;
  line-height: 1;
  padding: 2px 4px;
  border-radius: 4px;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}
.file-details-box {
  display: flex;
  flex-direction: column;
}
.file-name-text {
  font-size: 13.5px;
  color: #1e293b;
  line-height: 1.35;
}
.file-meta-sub {
  font-size: 11.5px;
  color: #64748b;
}
.file-size-badge {
  font-weight: 500;
}
.tier-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 10px;
  line-height: 1.3;
}
.tier-vm {
  background: #dcfce7;
  color: #15803d;
  border: 1px solid #bbf7d0;
}
.tier-nas {
  background: #ede9fe;
  color: #6d28d9;
  border: 1px solid #ddd6fe;
}
.tier-zalo {
  background: #e0f2fe;
  color: #0369a1;
  border: 1px solid #bae6fd;
}
.file-download-btn {
  background: #ffffff !important;
  color: #0284c7 !important;
  border: 1px solid rgba(0, 0, 0, 0.08) !important;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05) !important;
  transition: all 0.2s ease !important;
}
.file-download-btn:hover {
  background: #0284c7 !important;
  color: #ffffff !important;
  border-color: #0284c7 !important;
  transform: scale(1.08);
}
.file-card {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  border-radius: var(--radius-inputs);
  background: var(--color-soft-stone);
  border: 1px solid var(--color-chalk);
  transition: all 0.2s ease;
  max-width: 340px;
  min-width: 240px;
  box-sizing: border-box;
}
.chat-image-container {
  max-width: 360px;
  display: flex;
  flex-direction: column;
}
.chat-image-wrapper {
  position: relative;
  display: inline-flex;
  max-width: 100%;
  overflow: hidden;
  border-radius: var(--radius-cards, 10px);
}
.chat-image {
  max-width: min(100%, 360px);
  max-height: 320px;
  width: auto;
  height: auto;
  object-fit: contain;
  border-radius: var(--radius-cards, 10px);
  cursor: pointer;
  transition: transform 0.2s var(--ease-claude, ease);
  display: block;
}
.chat-image:hover { transform: scale(1.02); }
.chat-image-uploading-overlay {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(1.5px);
  border-radius: var(--radius-cards, 10px);
}
.chat-image-loading-placeholder {
  min-width: 180px;
  min-height: 120px;
  background: rgba(0, 0, 0, 0.04);
  border-radius: var(--radius-cards, 10px);
  padding: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}
:deep(.v-theme--dark) .chat-image-loading-placeholder {
  background: rgba(255, 255, 255, 0.05);
}
.image-is-loading {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}
.chat-image-error-box {
  background: rgba(0, 0, 0, 0.04);
  border: 1px dashed rgba(0, 0, 0, 0.18);
  max-width: 240px;
  cursor: default;
  user-select: none;
}
:deep(.v-theme--dark) .chat-image-error-box {
  background: rgba(255, 255, 255, 0.05);
  border: 1px dashed rgba(255, 255, 255, 0.2);
}
.chat-video { max-width: 100%; max-height: 300px; border-radius: var(--radius-cards); }
.emoji-item {
  width: 44px;
  height: 44px;
  font-size: 28px;
  line-height: 1.2;
  border-radius: 4px;
  transition: background-color 0.15s ease;
}
.emoji-item:hover {
  background-color: var(--color-chalk, #f0f0f0);
}

/* ── Reaction Bar & Buttons ── */
.message-row-wrapper {
  position: relative;
}

.message-container {
  position: relative;
}

.message-container:hover .message-action-bar {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}

.message-action-bar {
  position: absolute;
  top: -38px;
  z-index: 15;
  opacity: 0;
  pointer-events: none;
  transform: translateY(6px);
  transition: opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1), transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}

.message-action-bar-self {
  right: 0;
}

.message-action-bar-contact {
  left: 0;
}

.floating-reaction-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: #ffffff;
  border-radius: 28px;
  padding: 4px 8px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.15);
}

.reaction-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  background: transparent;
  border-radius: 50%;
  cursor: pointer;
  transition: transform 0.18s cubic-bezier(0.175, 0.885, 0.32, 1.275), background-color 0.15s ease;
  font-size: 1.35rem;
  line-height: 1;
  padding: 0;
}

.reaction-btn:hover {
  transform: scale(1.4) translateY(-3px);
  background-color: rgba(0, 0, 0, 0.04);
}

.reaction-btn.active-reaction {
  background-color: rgba(0, 104, 255, 0.12);
  transform: scale(1.15);
}

.reaction-btn-more {
  width: 28px;
  height: 28px;
  color: #65676b;
  border-radius: 50%;
  background: #f0f2f5;
  margin-left: 2px;
}

.reaction-btn-more:hover {
  background: #e4e6eb;
  color: #050505;
}

.reaction-btn-remove {
  width: 28px;
  height: 28px;
  color: #e41e3f;
  border-radius: 50%;
  background: #fef0f0;
  margin-left: 2px;
}

.reaction-btn-remove:hover {
  background: #fde2e2;
}

/* ── Message More Options Button (3 dots) ── */
.reaction-btn-more-options {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  cursor: pointer;
  border-radius: 50%;
  transition: background 0.15s ease;
  padding: 0;
  margin-left: 2px;
}

.reaction-btn-more-options:hover {
  background: rgba(0, 0, 0, 0.07);
}

/* ── Message More Options Menu Card ── */
.msg-more-menu {
  border: 1px solid rgba(0, 0, 0, 0.08) !important;
  backdrop-filter: blur(12px);
}

.msg-sender-badge {
  background: linear-gradient(135deg, rgba(99, 102, 241, 0.05) 0%, rgba(139, 92, 246, 0.05) 100%);
  min-height: 38px;
}

.msg-action-item {
  border-radius: 8px;
  margin: 2px 6px;
  transition: background 0.15s ease;
}

.msg-action-item:hover {
  background: rgba(0, 0, 0, 0.05) !important;
}

/* ── Reaction Summary Pill on Message ── */
.reaction-summary-pill {
  position: absolute;
  bottom: -11px;
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  white-space: nowrap;
  gap: 3px;
  background: #ffffff;
  padding: 2px 8px;
  border-radius: 14px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);
  cursor: pointer;
  z-index: 5;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
  user-select: none;
  max-width: max-content;
}

.reaction-summary-pill:hover {
  transform: scale(1.08);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
}

.reaction-pill-self {
  right: 8px;
}

.reaction-pill-contact {
  right: 8px;
}

.pill-emoji {
  font-size: 0.95rem;
  line-height: 1;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
}

.pill-count {
  font-size: 0.75rem;
  color: #4b4c4f;
  margin-left: 2px;
  line-height: 1;
  white-space: nowrap;
  flex-shrink: 0;
  display: inline-block;
  word-break: keep-all;
}

/* ── Reaction Detail Dialog ── */
.reaction-detail-dialog {
  background: #ffffff;
}

.drag-bar-indicator {
  width: 40px;
  height: 4px;
  background: #dcdfe4;
  border-radius: 2px;
}

.reaction-tabs-header {
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
  overflow-x: auto;
}

.reaction-tab-item {
  padding: 8px 12px;
  border-bottom: 2.5px solid transparent;
  color: #65676b;
  font-size: 0.95rem;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.reaction-tab-item:hover {
  color: #050505;
}

.reaction-tab-item.active-tab {
  color: #0068ff;
  border-bottom-color: #0068ff;
}

.reaction-user-row {
  background: #fdfaf3; /* Zalo soft warm highlight background */
  border: 1px solid rgba(0, 0, 0, 0.05);
  transition: background-color 0.15s ease;
}

.reaction-user-row:hover {
  background: #f7f3e8;
}

.user-row-emoji {
  font-size: 1.1rem;
}

.reaction-remove-pill-btn {
  background: #e4e6eb;
  color: #050505;
  border: none;
  border-radius: 18px;
  padding: 5px 16px;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.reaction-remove-pill-btn:hover {
  background: #d8dadf;
}

.emoji-item-mini {
  width: 36px;
  height: 36px;
  font-size: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  transition: background-color 0.15s ease;
}

.emoji-item-mini:hover {
  background-color: #f0f2f5;
}

/* Quick messages dropdown styling */
.quick-messages-dropdown {
  position: absolute;
  bottom: 100%;
  left: 8px;
  right: 8px;
  margin-bottom: 8px;
  background-color: #ffffff;
  z-index: 105;
  overflow: hidden;
  box-shadow: 0 -6px 22px rgba(0, 0, 0, 0.12), 0 6px 22px rgba(0, 0, 0, 0.12);
}

.v-theme--dark .quick-messages-dropdown {
  background-color: #1e1e1a;
  border-color: rgba(255, 255, 255, 0.15);
}

.quick-message-option-item {
  transition: background-color 0.15s ease;
}

.quick-message-option-item.active-option {
  background-color: rgba(0, 0, 0, 0.05);
}

.v-theme--dark .quick-message-option-item.active-option {
  background-color: rgba(255, 255, 255, 0.08);
}

/* Quick message attached images in autocomplete dropdown */
.quick-msg-images-preview {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
}

.quick-msg-img-container {
  position: relative;
  width: 38px;
  height: 38px;
  border-radius: 6px;
  flex-shrink: 0;
}

.quick-msg-thumb {
  width: 38px;
  height: 38px;
  object-fit: cover;
  border-radius: 6px;
  border: 1.5px solid rgba(0, 0, 0, 0.12);
  background-color: #f1f3f5;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  transition: transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.22s ease, border-color 0.2s ease;
  cursor: pointer;
  display: block;
  transform-origin: center right;
}

.quick-msg-thumb:hover {
  transform: scale(2.2);
  position: relative;
  z-index: 50;
  border-color: #1976d2;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
}

.v-theme--dark .quick-msg-thumb {
  border-color: rgba(255, 255, 255, 0.2);
  background-color: #2a2a2a;
}

.v-theme--dark .quick-msg-thumb:hover {
  border-color: #64b5f6;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
}

/* ── Pending Attachments Preview Bar ── */
.pending-attachments-bar {
  background: rgba(0, 0, 0, 0.02);
  scrollbar-width: thin;
  scrollbar-color: rgba(0,0,0,0.15) transparent;
}

.v-theme--dark .pending-attachments-bar {
  background: rgba(255, 255, 255, 0.04);
}

.pending-attachments-bar::-webkit-scrollbar {
  height: 4px;
}

.pending-attachments-bar::-webkit-scrollbar-thumb {
  background: rgba(0,0,0,0.15);
  border-radius: 2px;
}

.pending-attachment-item {
  transition: transform 0.15s ease;
}

.pending-attachment-item:hover {
  transform: scale(1.05);
}

.pending-attachment-item .v-btn {
  opacity: 0;
  transition: opacity 0.15s ease;
}

.pending-attachment-item:hover .v-btn {
  opacity: 1;
}
/* ── Internal Notes (Note Mode) Styles ── */
.note-mode-textarea .v-field,
.v-theme--dark .note-mode-textarea .v-field {
  background-color: #ffe0b2 !important;
  color: #5d4037 !important;
  border: none !important;
  box-shadow: none !important;
}

.note-mode-textarea textarea,
.note-mode-textarea input,
.v-theme--dark .note-mode-textarea textarea,
.v-theme--dark .note-mode-textarea input {
  color: #5d4037 !important;
}

.note-mode-textarea textarea::placeholder,
.v-theme--dark .note-mode-textarea textarea::placeholder {
  color: #8d6e63 !important;
  opacity: 0.8;
}

.message-bubble.note-message-bubble,
.v-theme--dark .message-bubble.note-message-bubble {
  background-color: #ffe0b2 !important;
  background: #ffe0b2 !important;
  color: #5d4037 !important;
  border: none !important;
}

.msg-time-note,
.v-theme--dark .msg-time-note {
  color: #8d6e63 !important;
  text-align: right;
}
/* Style for larger chat input text */
.chat-input-area .v-textarea textarea,
.chat-input-area .v-textarea input {
  font-size: 1.05rem !important;
  line-height: 1.5 !important;
}
/* Quote block styling */
.quoted-message-box {
  background-color: rgba(0, 104, 255, 0.08) !important;
  border-left: 3px solid #0068ff !important;
  border-radius: 6px;
}

.v-theme--dark .quoted-message-box {
  background-color: rgba(0, 104, 255, 0.15) !important;
  border-left: 3px solid #38bdf8 !important;
}

.quoted-message-thumb {
  width: 40px;
  height: 40px;
  object-fit: cover;
}

.quote-highlight-flash .message-bubble {
  box-shadow: 0 0 0 2px #0068ff, 0 4px 16px rgba(0, 104, 255, 0.25) !important;
  transition: box-shadow 0.3s ease;
}

/* ── Chat Messages Area Background ── */
.chat-messages-area {
  background-color: #eef0f3 !important; /* Authentic Zalo Light Mode chat background */
}

.v-theme--dark .chat-messages-area {
  background-color: #18191a !important; /* Authentic Zalo Dark Mode chat background */
}

/* ── Sender Name Label in Groups ── */
.sender-name-label {
  color: #65676b;
  font-size: 12px;
}

.v-theme--dark .sender-name-label {
  color: #9ca3af;
}

/* ── Message Bubbles & Generous Balanced Padding ── */
.message-bubble {
  padding: 10px 14px !important;
  border-radius: 12px !important;
  display: inline-block;
  min-width: 64px;
  max-width: 100%;
  box-sizing: border-box;
  word-break: break-word;
  overflow-wrap: anywhere;
  transition: all 0.15s ease;
}

.message-bubble.bubble-transparent {
  padding: 0 !important;
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
}

.message-text-content {
  font-size: 14px;
  line-height: 1.45;
  word-break: break-word;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  display: block;
}

.message-link {
  color: #0068ff;
  font-size: 14px;
  line-height: 1.45;
  word-break: break-all;
  overflow-wrap: anywhere;
  text-decoration: underline;
  display: inline;
}

.message-link:hover {
  color: #004bb5;
}

.link-card-bubble {
  max-width: 100%;
  word-break: break-all;
  overflow-wrap: anywhere;
}

.link-url-text {
  word-break: break-all;
  overflow-wrap: anywhere;
  white-space: normal;
}

.inline-link-icon {
  vertical-align: -2px;
  display: inline-block;
}

/* ── Inbound Message Bubble (Other members / Contact) ── */
.bubble-inbound {
  background-color: #ffffff !important;
  color: #080808 !important;
  border: 1px solid rgba(0, 0, 0, 0.08) !important;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04) !important;
}

.v-theme--dark .bubble-inbound {
  background-color: #242526 !important;
  color: #e4e6eb !important;
  border: 1px solid rgba(255, 255, 255, 0.08) !important;
  box-shadow: none !important;
}

/* ── Outbound Message Bubble (Self / My messages) ── */
.bubble-outbound {
  background-color: #e5efff !important; /* Zalo light blue bubble */
  color: #080808 !important;
  border: 1px solid #cce0ff !important;
  box-shadow: 0 1px 2px rgba(0, 104, 255, 0.06) !important;
}

.v-theme--dark .bubble-outbound {
  background-color: #1e3a5f !important; /* Zalo Dark blue bubble */
  color: #ffffff !important;
  border: 1px solid rgba(0, 104, 255, 0.3) !important;
  box-shadow: none !important;
}

.bubble-outbound .message-text-content {
  color: #080808 !important;
}

.v-theme--dark .bubble-outbound .message-text-content {
  color: #ffffff !important;
}

/* ── Timestamp inside bubbles ── */
.msg-time {
  margin-top: 5px !important;
  font-size: 11px !important;
  line-height: 1;
}

.msg-time-contact {
  color: #8a8d91 !important;
  text-align: left;
}

.v-theme--dark .msg-time-contact {
  color: #9ca3af !important;
}

.msg-time-self {
  color: #65676b !important;
  text-align: right;
}

.v-theme--dark .msg-time-self {
  color: rgba(255, 255, 255, 0.65) !important;
}

/* ── Image with Caption Bubble Overrides ── */
.bubble-with-image-caption {
  padding: 0 !important;
  overflow: hidden;
  max-width: 360px !important;
}

.chat-image-with-caption {
  border-bottom-left-radius: 0 !important;
  border-bottom-right-radius: 0 !important;
  display: block;
  margin: 0;
  width: 100%;
  max-height: 280px;
  object-fit: cover;
  object-position: center;
}

.image-caption-text {
  padding: 8px 12px 6px 12px;
  word-break: break-word;
}

/* ── Failed Message Style Overrides ── */
.bubble-failed-border {
  border: 1.5px solid #ef4444 !important;
  background-color: rgba(239, 68, 68, 0.05) !important;
}

.msg-failed-actions {
  border-top: 1px solid rgba(239, 68, 68, 0.25) !important;
}

/* ── Mentions Highlight ── */
:deep(.mention-tag) {
  color: #0068ff !important;
  font-weight: 600 !important;
}

.v-theme--dark :deep(.mention-tag) {
  color: #38bdf8 !important;
  font-weight: 600 !important;
}

/* ── Zalo PC Header (Heightened & Balanced) ── */
.zalo-chat-header {
  height: 68px !important;
  min-height: 68px !important;
  padding: 12px 20px !important;
  background-color: var(--v-theme-surface);
  border-bottom: 1px solid rgba(128, 128, 128, 0.12);
  display: flex;
  align-items: center;
}

.zalo-header-avatar {
  background-color: #0068ff;
  border: 1px solid rgba(128, 128, 128, 0.12);
}

.zalo-header-btn {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  border: none;
  background: transparent;
  cursor: pointer;
  color: inherit;
  opacity: 0.75;
  transition: all 0.15s ease;
  display: flex;
  align-items: center;
  justify-content: center;
}

.zalo-header-btn:hover {
  background-color: rgba(128, 128, 128, 0.12);
  opacity: 1;
}

.zalo-header-btn.is-active {
  background-color: rgba(0, 104, 255, 0.15);
  color: #0068ff;
  opacity: 1;
}

/* ── Zalo PC Input & Toolbar ── */
.zalo-chat-input-container {
  background-color: var(--v-theme-surface);
  border-top: 1px solid rgba(128, 128, 128, 0.12);
  min-height: 105px;
}

.zalo-chat-toolbar {
  border-bottom: 1px solid rgba(128, 128, 128, 0.08);
  padding: 0 12px !important;
  height: 34px;
  min-height: 34px;
}

.zalo-chat-input-row {
  min-height: 58px;
  padding: 4px 16px 8px !important;
}

.zalo-tool-icon-btn {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  border: none;
  background: transparent;
  cursor: pointer;
  color: inherit;
  opacity: 0.7;
  transition: all 0.15s ease;
}

.zalo-tool-icon-btn:hover {
  background-color: rgba(128, 128, 128, 0.12);
  opacity: 1;
}

.zalo-tool-icon-btn.is-note-active {
  background-color: #ff9800;
  color: #ffffff;
  opacity: 1;
}

.zalo-input-textarea :deep(.v-field),
.zalo-input-textarea :deep(.v-field__outline),
.zalo-input-textarea :deep(.v-field__overlay),
.zalo-input-textarea :deep(.v-field__loader),
.zalo-input-textarea :deep(.v-field--focused),
.zalo-input-textarea :deep(.v-field--variant-plain) {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  --v-field-border-width: 0px !important;
  background: transparent !important;
}

.zalo-input-textarea :deep(.v-field__outline__start),
.zalo-input-textarea :deep(.v-field__outline__notch),
.zalo-input-textarea :deep(.v-field__outline__end) {
  border: none !important;
  display: none !important;
}

.zalo-input-textarea :deep(textarea) {
  font-size: 14.5px;
  line-height: 1.5;
  padding: 4px 0;
  min-height: 48px;
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  resize: none;
}

.zalo-input-textarea :deep(textarea:focus),
.zalo-input-textarea :deep(textarea:focus-visible) {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}

.zalo-send-circle-btn {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background-color: #0068ff;
  border: none;
  cursor: pointer;
  transition: transform 0.15s ease, background-color 0.15s ease;
  box-shadow: 0 2px 8px rgba(0, 104, 255, 0.35);
}

.zalo-send-circle-btn:hover {
  background-color: #005ae0;
  transform: scale(1.05);
}

.zalo-send-circle-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

.zalo-like-btn {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: none;
  background: transparent;
  cursor: pointer;
  transition: transform 0.15s ease;
}

.zalo-like-btn:hover {
  transform: scale(1.18);
}

/* ── AI Context Boundary Badges & Dividers ── */
.ai-context-boundary-divider {
  position: relative;
  z-index: 2;
  user-select: none;
}

.ai-context-pill {
  background: linear-gradient(135deg, #0068ff 0%, #0052cc 100%);
  color: #ffffff;
  box-shadow: 0 3px 12px rgba(0, 104, 255, 0.35);
  font-size: 12px;
  line-height: 1.2;
  border: 1px solid rgba(255, 255, 255, 0.25);
  transition: all 0.2s ease;
}

.ai-context-pill:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 16px rgba(0, 104, 255, 0.45);
}

.ai-context-end-pill {
  background: linear-gradient(135deg, #495057 0%, #343a40 100%) !important;
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.25) !important;
}

.ai-context-pill-title {
  font-weight: 700;
  letter-spacing: 0.2px;
}

.ai-context-pill-subtitle,
.ai-context-pill-sub {
  font-size: 11px;
  opacity: 0.85;
}

.ai-context-close-btn {
  background: rgba(255, 255, 255, 0.2);
  border: none;
  border-radius: 50%;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease;
}

.ai-context-close-btn:hover {
  background: rgba(255, 255, 255, 0.4);
  transform: scale(1.1);
}

.active-context-marker {
  color: #0068ff !important;
  background-color: rgba(0, 104, 255, 0.1) !important;
}

/* ── Message Date / Time Divider (Zalo style) ── */
.message-date-divider-wrapper {
  pointer-events: none;
  user-select: none;
  position: relative;
  z-index: 1;
}

.message-date-divider-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(0, 0, 0, 0.3);
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  padding: 3px 12px;
  border-radius: 9999px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  letter-spacing: 0.1px;
}

.v-theme--dark .message-date-divider-pill {
  background-color: rgba(255, 255, 255, 0.16);
  color: #f3f4f6;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
}

/* ── Call Event Card ── */
.call-event-card {
  min-width: 200px;
  max-width: 320px;
  padding: 4px 2px;
}

.call-icon-circle {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  transition: transform 0.2s ease;
}

.call-event-card:hover .call-icon-circle {
  transform: scale(1.06);
}

.call-title {
  font-size: 13.5px;
  line-height: 1.3;
}

.call-duration-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 10px;
  background: rgba(16, 185, 129, 0.15);
  color: #10b981;
}

.call-subtitle {
  font-size: 11.5px;
  line-height: 1.25;
}

/* ── Chat Drag & Drop Overlay ── */
.chat-drag-overlay {
  position: absolute;
  inset: 0;
  background: rgba(var(--v-theme-surface), 0.94);
  border: 2px dashed rgba(var(--v-theme-primary), 0.8);
  border-radius: 8px;
  z-index: 25;
  pointer-events: none;
  backdrop-filter: blur(3px);
  animation: pulse-border 1.5s infinite;
}

@keyframes pulse-border {
  0%, 100% {
    border-color: rgba(var(--v-theme-primary), 0.9);
  }
  50% {
    border-color: rgba(var(--v-theme-primary), 0.4);
  }
}

.chat-input-area.is-drag-over {
  border-color: rgba(var(--v-theme-primary), 0.8) !important;
}

/* ── Contact Card Bubble Styles (Zalo Contact Card / QR Share Contact) ── */
.zalo-contact-card-bubble {
  max-width: 350px;
  width: 100%;
}

.contact-card-avatar {
  border: 1px solid rgba(0, 0, 0, 0.08);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  border-radius: 10px !important;
}

.v-theme--dark .contact-card-avatar {
  border-color: rgba(255, 255, 255, 0.12);
}

.contact-card-surface {
  border-radius: 12px;
  padding: 12px 14px;
  background: #ffffff;
  border: 1px solid rgba(0, 104, 255, 0.22);
  box-shadow: 0 2px 12px rgba(0, 104, 255, 0.08);
  position: relative;
  overflow: hidden;
}

.contact-card-icon-wrap {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(0, 104, 255, 0.1);
}

.contact-card-phone {
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 1.1rem;
  letter-spacing: 0.5px;
}

.contact-copy-btn {
  width: 24px;
  height: 24px;
  opacity: 0.85;
}
.contact-copy-btn:hover {
  opacity: 1;
}

.contact-card-qr-box {
  width: 68px;
  height: 68px;
  background: #ffffff;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 6px;
  padding: 3px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
  transition: transform 0.15s ease;
}

.contact-card-qr-box:hover {
  transform: scale(1.05);
}

.contact-card-qr-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 4px;
}

.contact-card-actions {
  border-top: 1px solid rgba(0, 0, 0, 0.06);
}

.v-theme--dark .contact-card-surface {
  background: #242526;
  border-color: rgba(0, 104, 255, 0.35);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.4);
}

.v-theme--dark .contact-card-label {
  color: #e4e6eb !important;
}

.v-theme--dark .contact-card-actions {
  border-top-color: rgba(255, 255, 255, 0.08);
}

/* ── Bank Card Bubble Styles (Zalo Zinstant Bankcard) ── */
.zalo-bank-card-bubble {
  max-width: 320px;
  width: 100%;
}

.bank-card-surface {
  border-radius: 12px;
  padding: 14px 16px;
  color: #ffffff;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
  position: relative;
  overflow: hidden;
  background-color: #0e1e40;
}

.bank-card-logo {
  width: 24px;
  height: 24px;
  border-radius: 4px;
  object-fit: contain;
  background: rgba(255, 255, 255, 0.9);
  padding: 1px;
}

.bank-card-number {
  font-family: 'Consolas', 'Courier New', monospace;
  letter-spacing: 0.5px;
}

.bank-copy-btn {
  width: 24px;
  height: 24px;
  opacity: 0.85;
}
.bank-copy-btn:hover {
  opacity: 1;
}

.bank-card-qr-box {
  width: 74px;
  height: 74px;
  background: #ffffff;
  border-radius: 6px;
  padding: 3px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
  transition: transform 0.15s ease;
}

.bank-card-qr-box:hover {
  transform: scale(1.05);
}

.bank-card-qr-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 4px;
}

/* ── Revoked Message Bubble (OCMS Anti-Revoke Audit for Customer Messages) ── */
.bubble-revoked {
  border: 1.5px dashed rgba(239, 68, 68, 0.55) !important;
  position: relative;
  background-color: #ffffff !important;
}
.bubble-revoked.bubble-inbound {
  background-color: #ffffff !important;
  color: #080808 !important;
  border: 1.5px dashed rgba(239, 68, 68, 0.55) !important;
}
.v-theme--dark .bubble-revoked,
.v-theme--dark .bubble-revoked.bubble-inbound {
  background-color: #242526 !important;
  color: #e4e6eb !important;
  border-color: rgba(239, 68, 68, 0.55) !important;
}
.revoked-notice-banner {
  font-size: 11px;
  line-height: 1.3;
  letter-spacing: 0.1px;
  width: fit-content;
}
.revoked-banner-self {
  background: rgba(239, 68, 68, 0.12);
  color: #dc2626;
}
.revoked-banner-contact {
  background: rgba(239, 68, 68, 0.12);
  color: #dc2626;
}

/* ── Header Tags Bar (Smooth dynamic overflow & hidden scrollbar) ── */
.header-tags-bar {
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.header-tags-bar::-webkit-scrollbar {
  display: none;
}
.header-tag-chip {
  transition: transform 0.15s ease, opacity 0.15s ease;
}
.header-tag-chip:hover {
  opacity: 0.85;
  transform: translateY(-1px);
}

/* ── Bulk Message Actions ── */
.bulk-msg-action-group {
  opacity: 0;
  transition: opacity 0.15s ease, transform 0.15s ease;
  pointer-events: none;
}
.message-row-wrapper:hover .bulk-msg-action-group,
.bulk-msg-action-group.is-ticked,
.bulk-msg-action-group.has-any-selection {
  opacity: 1;
  pointer-events: auto;
}

.bulk-select-box-btn {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  border: 1.5px solid rgba(var(--v-theme-on-surface), 0.35);
  background: rgb(var(--v-theme-surface));
  cursor: pointer;
  transition: all 0.15s ease;
  padding: 0;
}
.bulk-select-box-btn:hover {
  border-color: rgb(var(--v-theme-primary));
}
.bulk-select-box-btn.is-checked {
  background-color: rgb(var(--v-theme-primary));
  border-color: rgb(var(--v-theme-primary));
}

.bulk-draft-delete-btn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: none;
  background: transparent;
  cursor: pointer;
  transition: background-color 0.15s ease;
  padding: 0;
}
.bulk-draft-delete-btn:hover {
  background-color: rgba(239, 68, 68, 0.12);
}

.bulk-black-send-btn {
  background-color: #0f172a;
  color: #ffffff;
  border: none;
  border-radius: 9999px;
  padding: 5px 13px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.25);
  white-space: nowrap;
}
.bulk-black-send-btn:hover:not(:disabled) {
  background-color: #1e293b;
  transform: translateY(-1px);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.3);
}
.bulk-black-send-btn:active:not(:disabled) {
  transform: translateY(0);
}
.bulk-black-send-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.bulk-black-send-label {
  font-size: 12px;
  line-height: 1;
}
</style>

