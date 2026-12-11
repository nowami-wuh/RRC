import React, { useEffect, useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { deleteChatMessage, editAdminInquiryMessage, fetchAdminInquiries, fetchAdminInquiryProfiles, fetchAdminRequests, sendAdminInquiryReply, fetchUser, fetchUserPresenceStatuses, markConversationRead, deleteConversation, updateAdminRequest } from '../../api/api';
import { formatTime12Hour } from '../../utils/dateTime';

function getMessageDateHeader(createdAt, timeLabel) {
  if (!createdAt) return null;
  const msgDate = new Date(createdAt);
  if (isNaN(msgDate.getTime())) return null;

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  const targetDay = new Date(msgDate.getFullYear(), msgDate.getMonth(), msgDate.getDate());

  if (targetDay.getTime() === today.getTime()) {
    return 'Today';
  } else if (targetDay.getTime() === yesterday.getTime()) {
    return 'Yesterday';
  } else if (now.getFullYear() === msgDate.getFullYear()) {
    return msgDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  } else {
    return msgDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }
}

export default function AdminInquiries() {
  const [messages, setMessages] = useState([]);
  const [activeConv, setActiveConv] = useState('');
  const [reply, setReply] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [unreadConversationIds, setUnreadConversationIds] = useState(new Set());
  const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 780 : false));
  const [showChatView, setShowChatView] = useState(false);
  const [adminRequests, setAdminRequests] = useState([]);
  const [receiptPromptMsgIndex, setReceiptPromptMsgIndex] = useState(null);
  const [customerAvatars, setCustomerAvatars] = useState({});
  const [customerOnlineStatus, setCustomerOnlineStatus] = useState({});
  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [expandedOriginalId, setExpandedOriginalId] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const [touchStartX, setTouchStartX] = useState(0);
  const [touchCurrentX, setTouchCurrentX] = useState(0);
  const [swipingMsgId, setSwipingMsgId] = useState(null);
  const [messageMenu, setMessageMenu] = useState(null);
  const [messageActionError, setMessageActionError] = useState('');
  const [photoViewer, setPhotoViewer] = useState(null);
  const [photoZoom, setPhotoZoom] = useState(1);
  const [photoBaseScale, setPhotoBaseScale] = useState(1);
  const [photoImageSize, setPhotoImageSize] = useState(null);
  const [photoActionLoading, setPhotoActionLoading] = useState(false);
  const [photoActionError, setPhotoActionError] = useState('');
  const photoStageRef = useRef(null);
  const messageLongPressTimer = useRef(null);

  const handleTouchStart = (e, msgId) => {
    setTouchStartX(e.touches[0].clientX);
    setSwipingMsgId(msgId);
    messageLongPressTimer.current = window.setTimeout(() => {
      const message = activeMessages.find((item) => (item.id || activeMessages.indexOf(item)) === msgId);
      if (!message || message.isDeleted) return;
      setMessageMenu({ message, x: e.touches[0].clientX, y: e.touches[0].clientY });
      setTouchCurrentX(0);
    }, 550);
  };

  const handleTouchMove = (e) => {
    if (!swipingMsgId) return;
    const currentX = e.touches[0].clientX;
    const diff = currentX - touchStartX;
    if (diff > 0 && diff < 100) {
      setTouchCurrentX(diff);
    }
  };

  const handleTouchEnd = (msg) => {
    if (messageLongPressTimer.current) {
      window.clearTimeout(messageLongPressTimer.current);
      messageLongPressTimer.current = null;
    }
    if (swipingMsgId && touchCurrentX > 40) {
      setReplyingTo(msg);
    }
    setTouchStartX(0);
    setTouchCurrentX(0);
    setSwipingMsgId(null);
  };

  const handleMessageContextMenu = (event, message) => {
    event.preventDefault();
    if (message.isDeleted) return;
    setMessageMenu({ message, x: event.clientX, y: event.clientY });
  };

  // Long-press on conversation items
  const [longPressConvId, setLongPressConvId] = useState(null);
  const [longPressPos, setLongPressPos] = useState({ x: 0, y: 0 });
  const longPressTimer = useRef(null);

  const handleConvPressStart = (e, convId) => {
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    longPressTimer.current = setTimeout(() => {
      setLongPressConvId(convId);
      setLongPressPos({ x: clientX, y: clientY });
    }, 600);
  };

  const handleConvPressEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleConvLongPressDelete = () => {
    if (longPressConvId) {
      // Directly delete the long-pressed conversation without relying on async state update
      handleDeleteConversation(longPressConvId);
    }
    setLongPressConvId(null);
  };

  const fileInputRef = useRef(null);
  const chatMessagesRef = useRef(null);
  const receiptFocusConsumedRef = useRef(false);
  const location = useLocation();
  const navigate = useNavigate();
  const selectCustomerId = location.state?.selectCustomerId || null;
  const selectCustomerName = location.state?.selectCustomerName || null;
  const selectMessageId = location.state?.selectMessageId || null;
  const selectRequestCode = location.state?.selectRequestCode || null;
  const openReceipt = location.state?.openReceipt === true;

  useEffect(() => {
    Promise.all([fetchAdminInquiries(), fetchAdminRequests()])
      .then(([inquiryData, requestData]) => {
        const msgs = inquiryData.messages || [];
        setMessages(msgs.map((message) => ({ ...message, time: formatTime12Hour(message.time) })));
        setAdminRequests(requestData.requests || []);
        // Auto-select the conversation passed from AdminRequests
        if (selectCustomerId) {
          setActiveConv(selectCustomerId);
          // Keep the receipt target until the conversation messages are loaded.
          if (!selectMessageId && !selectRequestCode) navigate('/admin/inquiries', { replace: true, state: {} });
        }
      })
      .catch(() => {});
  // Re-run whenever a new selectCustomerId is injected via navigation state
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectCustomerId, selectMessageId, selectRequestCode]);

  // Filter out seed/dummy data
  const filteredMessages = messages.filter(
    (m) => m.senderName !== 'Sample User' && m.text !== 'Sample Message'
  );

  // Build conversation list: each unique customer thread, regardless of who sent the first message.
  // Key = customerPublicId, value = { id, name, messages[] }
  const conversationMap = {};
  filteredMessages.forEach((msg) => {
    if (!msg.customerPublicId) return;

    const fallbackName = selectCustomerName || `Customer ${msg.customerPublicId.slice(-6)}`;

    if (!conversationMap[msg.customerPublicId]) {
      conversationMap[msg.customerPublicId] = {
        id: msg.customerPublicId,
        name: msg.senderRole === 'customer' ? msg.senderName || fallbackName : fallbackName,
        messages: [],
      };
    }

    if (msg.senderRole === 'customer' && msg.senderName) {
      conversationMap[msg.customerPublicId].name = msg.senderName;
    }

    conversationMap[msg.customerPublicId].messages.push(msg);
  });

  // If navigated from a request but this customer has no messages yet,
  // create a stub conversation so the chat panel opens for them
  if (selectCustomerId && !conversationMap[selectCustomerId]) {
    conversationMap[selectCustomerId] = {
      id: selectCustomerId,
      name: selectCustomerName || selectCustomerId,
      messages: [],
    };
  }

  const conversations = Object.values(conversationMap);

  // Filter conversations by search input (by name or ID) and sort newest-first
  const displayedConversations = conversations
    .filter((conv) =>
      conv.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      conv.id.toLowerCase().includes(searchQuery.toLowerCase())
    )
    .sort((a, b) => {
      const aLast = a.messages && a.messages.length ? a.messages[a.messages.length - 1] : null;
      const bLast = b.messages && b.messages.length ? b.messages[b.messages.length - 1] : null;
      const aTime = aLast && aLast.createdAt ? new Date(aLast.createdAt).getTime() : 0;
      const bTime = bLast && bLast.createdAt ? new Date(bLast.createdAt).getTime() : 0;
      return bTime - aTime;
    });
  const unreadCount = displayedConversations.filter((conv) => unreadConversationIds.has(conv.id) && conv.id !== activeConv).length;

  useEffect(() => {
    if (!messages.length) return;

    setUnreadConversationIds((prev) => {
      const next = new Set(prev);
      messages.forEach((msg) => {
        // Only consider customer-sent messages that are not already marked read
        if (
          msg.customerPublicId &&
          msg.senderRole === 'customer' &&
          !msg.isRead &&
          msg.customerPublicId !== activeConv
        ) {
          next.add(msg.customerPublicId);
        }
      });
      return next;
    });
  }, [messages, activeConv]);

  useEffect(() => {
    if (!activeConv) return;

    setUnreadConversationIds((prev) => {
      if (!prev.has(activeConv)) return prev;
      const next = new Set(prev);
      next.delete(activeConv);
      return next;
    });
  }, [activeConv]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 780px)');
    const updateViewport = () => setIsMobile(mediaQuery.matches);

    updateViewport();
    mediaQuery.addEventListener?.('change', updateViewport);
    mediaQuery.addListener?.(updateViewport);

    return () => {
      mediaQuery.removeEventListener?.('change', updateViewport);
      mediaQuery.removeListener?.(updateViewport);
    };
  }, []);

  useEffect(() => {
    if (!isMobile) {
      setShowChatView(false);
      return;
    }

    setShowChatView(Boolean(activeConv));
  }, [activeConv, isMobile]);

  // Auto-select first conversation only if no selectCustomerId was passed
  useEffect(() => {
    if (!activeConv && !selectCustomerId && displayedConversations.length > 0 && !isMobile) {
      setActiveConv(displayedConversations[0].id);
    }
  }, [displayedConversations.length, activeConv, selectCustomerId, isMobile]);

  // Start newly opened conversations at the latest message without reacting to later updates.
  useEffect(() => {
    if (!activeConv || openReceipt) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const chatMessages = chatMessagesRef.current;
      if (chatMessages) chatMessages.scrollTop = chatMessages.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeConv]);

  // Load all inquiry profiles together so avatars appear without waiting for a conversation click.
  useEffect(() => {
    const customerIds = [...new Set([
      ...messages.map((message) => message.customerPublicId).filter(Boolean),
      activeConv,
    ].filter((customerId) => typeof customerId === 'string' && customerId.trim()))];
    if (customerIds.length === 0) return undefined;

    let active = true;
    const profileIds = customerIds.filter((customerId) => !Object.prototype.hasOwnProperty.call(customerAvatars, customerId));
    if (profileIds.length === 0) return undefined;

    fetchAdminInquiryProfiles(profileIds)
      .then((profiles) => {
        if (!active) return;
        const users = profiles.map((profile) => ({ id: profile.id, user: profile }));

        setCustomerAvatars((prev) => users.reduce((next, { id, user }) => ({
          ...next,
          [id]: user.avatar || null,
        }), prev));
        setMessages((prev) => {
          let changed = false;
          const next = prev.map((message) => {
            const user = users.find(({ id }) => id === message.customerPublicId)?.user;
            if (!user?.username || message.senderRole !== 'customer' || message.senderName === user.username) {
              return message;
            }
            changed = true;
            return { ...message, senderName: user.username };
          });
          return changed ? next : prev;
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [activeConv, customerAvatars, messages]);

  // Presence is polled separately so status stays live without re-downloading avatars.
  const presenceUserIdsKey = JSON.stringify([...new Set([
    ...messages.map((message) => message.customerPublicId).filter(Boolean),
    activeConv,
  ].filter((customerId) => typeof customerId === 'string' && customerId.trim()))].sort());
  useEffect(() => {
    const customerIds = JSON.parse(presenceUserIdsKey);
    if (customerIds.length === 0) return undefined;

    let active = true;
    const refreshPresence = () => {
      if (document.visibilityState !== 'visible') return;
      fetchUserPresenceStatuses(customerIds)
        .then(({ statuses }) => {
          if (!active) return;
          setCustomerOnlineStatus((prev) => ({ ...prev, ...statuses }));
        })
        .catch(() => {});
    };

    refreshPresence();
    const interval = window.setInterval(refreshPresence, 30000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshPresence();
    };
    window.addEventListener('focus', refreshPresence);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshPresence);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [presenceUserIdsKey]);

  const activeConversation = conversationMap[activeConv];
  const activeMessages = activeConversation?.messages || [];
  const requestCodeFromMessage = (message) => {
    const match = String(message?.text || '').match(/Downpayment receipt submitted for ([^.\s]+)\./i);
    return match?.[1] || null;
  };
  const activeReceiptRequest = selectRequestCode
    ? adminRequests.find((req) => String(req.id) === String(selectRequestCode))
    : null;
  const activeCustomerRequests = adminRequests.filter((req) => {
    const requestCustomerId = req.customerId || req.customer_public_id || req.customerId?.toString?.();
    return requestCustomerId && String(requestCustomerId) === String(activeConv);
  });
  const activeBookingRequest = activeReceiptRequest
    || activeCustomerRequests.find((req) => req.type === 'rent')
    || activeCustomerRequests[0];
  const photoRequest = photoViewer?.requestCode
    ? adminRequests.find((request) => String(request.id) === String(photoViewer.requestCode))
    : photoViewer?.request || null;
  const photoRequestIsPaid = photoRequest?.payment?.status === 'paid'
    || photoRequest?.billing?.downpaymentStatus === 'paid'
    || photoRequest?.billing?.downpaymentPaid === true
    || photoRequest?.billing?.paymentStatus === 'paid';

  useEffect(() => {
    if (!photoViewer) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setPhotoViewer(null);
      if (event.key === '+' || event.key === '=') setPhotoZoom((zoom) => Math.min(4, zoom + 0.25));
      if (event.key === '-') setPhotoZoom((zoom) => Math.max(0.5, zoom - 0.25));
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [photoViewer]);

  const openPhotoViewer = (image, request) => {
    setPhotoViewer({ image, request: request || null, requestCode: request?.id || null });
    setPhotoZoom(1);
    setPhotoBaseScale(1);
    setPhotoImageSize(null);
    setPhotoActionError('');
  };

  const markPhotoRequestPaid = async () => {
    if (!photoRequest || photoRequestIsPaid || photoActionLoading) return;
    const billing = photoRequest.billing || {};
    const total = Number(billing.total || 0);
    const downpayment = Number(
      billing.downpaymentAmount
      || billing.downpayment
      || photoRequest.payment?.amount
      || total * 0.2,
    );

    setPhotoActionLoading(true);
    setPhotoActionError('');
    try {
      const response = await updateAdminRequest(photoRequest.id, {
        status: 'upcoming',
        billing: {
          ...billing,
          downpaymentStatus: 'paid',
          downpaymentPaid: true,
          downpayment,
          downpaymentAmount: downpayment,
          downpaymentRecordedAt: new Date().toISOString(),
          paymentMethod: 'chat_receipt',
        },
      });
      const updatedRequest = response.request;
      if (!updatedRequest) throw new Error('The server did not return the updated request.');
      setAdminRequests((previous) => previous.map((request) => (
        String(request.id) === String(updatedRequest.id) ? updatedRequest : request
      )));
      setPhotoViewer((previous) => previous ? { ...previous, request: updatedRequest } : previous);
    } catch (error) {
      setPhotoActionError(error.message || `Unable to mark request ${photoRequest.id} as paid.`);
    } finally {
      setPhotoActionLoading(false);
    }
  };

  useEffect(() => {
    if (!openReceipt) {
      receiptFocusConsumedRef.current = false;
    }
  }, [openReceipt]);

  useEffect(() => {
    if (
      !openReceipt
      || receiptFocusConsumedRef.current
      || (!selectMessageId && !selectRequestCode)
      || !activeMessages.length
    ) return;
    const requestCode = String(selectRequestCode || '');
    const messageIndex = activeMessages.findIndex((item) => (
      (selectMessageId && String(item.id) === String(selectMessageId))
      || (
        requestCode
        && item.senderRole === 'customer'
        && item.image
        && String(item.text || '').includes(`Downpayment receipt submitted for ${requestCode}`)
      )
    ));
    if (messageIndex < 0) return;
    const message = activeMessages[messageIndex];
    receiptFocusConsumedRef.current = true;
    const timer = window.setTimeout(() => scrollToMessage(message.id || messageIndex), 0);
    navigate('/admin/inquiries', { replace: true, state: {} });
    return () => window.clearTimeout(timer);
  }, [openReceipt, selectMessageId, selectRequestCode, activeMessages, navigate]);

  const handleSelectConversation = (conversationId) => {
    if (openReceipt) {
      receiptFocusConsumedRef.current = true;
      navigate('/admin/inquiries', { replace: true, state: {} });
    }
    setActiveConv(conversationId);
    if (isMobile) {
      setShowChatView(true);
    }
  };

  // Persist read state on server when opening a conversation
  useEffect(() => {
    if (!activeConv) return;
    // remove from local unread set immediately
    setUnreadConversationIds((prev) => {
      if (!prev.has(activeConv)) return prev;
      const next = new Set(prev);
      next.delete(activeConv);
      return next;
    });

    // Mark messages locally as read to avoid re-adding them when messages update
    setMessages((prev) => prev.map((m) => (m.customerPublicId === activeConv ? { ...m, isRead: true } : m)));

    // Tell server this conversation has been read
    (async () => {
      try {
        await markConversationRead(activeConv);
      } catch (e) {
        // ignore failures — local state still cleared
      }
    })();
  }, [activeConv]);

  // Clear swipe/reply UI state when switching conversations so it doesn't carry over
  useEffect(() => {
    setTouchStartX(0);
    setTouchCurrentX(0);
    setSwipingMsgId(null);
    setReplyingTo(null);
  }, [activeConv]);

  const handleBackToList = () => {
    setShowChatView(false);
  };

  const [showInfo, setShowInfo] = useState(false);
  const [infoData, setInfoData] = useState(null);
  const [infoLoading, setInfoLoading] = useState(false);

  const handleShowInfo = async () => {
    if (!activeConv) return;
    setInfoLoading(true);
    try {
      const res = await fetchUser(activeConv);
      setInfoData(res.user || res);
      setShowInfo(true);
    } catch (_) {
      setInfoData(null);
      setShowInfo(true);
    } finally {
      setInfoLoading(false);
    }
  };

  const formatPhilippinePhone = (phone) => {
    const cleaned = String(phone || '').replace(/\D/g, '');
    return cleaned.length === 11 && cleaned.startsWith('09') ? cleaned : '';
  };

  const handlePhoneCall = async () => {
    if (!activeConv) return;
    let phone = infoData?.phone;
    if (!phone) {
      setInfoLoading(true);
      try {
        const res = await fetchUser(activeConv);
        const user = res.user || res;
        phone = user?.phone;
        setInfoData(user);
      } catch (_) {
        phone = '';
      } finally {
        setInfoLoading(false);
      }
    }

    const formattedPhone = formatPhilippinePhone(phone);
    if (!formattedPhone) {
      window.alert('Unable to place call. The customer phone number must be an 11-digit Philippine number starting with 09.');
      return;
    }
    window.location.href = `tel:${formattedPhone}`;
  };

  const handleDeleteConversation = async (conversationIdParam) => {
    const targetConv = conversationIdParam || activeConv;
    if (!targetConv) return;
    const ok = window.confirm(`Delete all chat messages for customer ${targetConv}? This cannot be undone.`);
    if (!ok) return;
    try {
      await deleteConversation(targetConv);
      // remove from local messages and unread set
      setMessages((prev) => prev.filter((m) => m.customerPublicId !== targetConv));
      setUnreadConversationIds((prev) => {
        if (!prev.has(targetConv)) return prev;
        const next = new Set(prev);
        next.delete(targetConv);
        return next;
      });
      // If we deleted the currently active conversation, clear it and hide chat on mobile
      if (activeConv === targetConv) {
        setActiveConv('');
        if (isMobile) setShowChatView(false);
      }
      setShowInfo(false);
    } catch (e) {
      // ignore; could show error toast later
    }
  };

  const scrollToMessage = (targetId) => {
    const el = document.getElementById(`msg-${targetId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedId(targetId);
      setTimeout(() => setHighlightedId(null), 2000);
    }
  };

  const startEditing = (message) => {
    if (message.senderRole !== 'admin' || message.image || !message.id) return;
    setEditingMessage(message);
    setReply(message.text || '');
    setReplyingTo(null);
  };

  const cancelEditing = () => {
    setEditingMessage(null);
    setReply('');
  };

  const handleEdit = async () => {
    if (!editingMessage || !reply.trim()) return;
    try {
      const response = await editAdminInquiryMessage(editingMessage.id, {
        text: reply.trim(),
        senderRole: 'admin',
        customerPublicId: activeConv,
      });
      setMessages((prev) => prev.map((message) => message.id === editingMessage.id ? response.message : message));
      cancelEditing();
    } catch (_) {}
  };

  const handleDeleteMessage = async (message) => {
    if (!message?.id || !window.confirm('Delete this message? The original content will no longer be visible.')) return;
    try {
      const response = await deleteChatMessage(message.id);
      setMessages((prev) => prev.map((item) => {
        if (item.id === message.id) return response.message;
        if (String(item.replyTo?.id) === String(message.id)) {
          return {
            ...item,
            replyTo: { ...item.replyTo, text: 'This message is deleted', image: null, isDeleted: true },
          };
        }
        return item;
      }));
      if (editingMessage?.id === message.id) cancelEditing();
      if (replyingTo?.id === message.id) setReplyingTo(null);
      setMessageActionError('');
      setMessageMenu(null);
    } catch (error) {
      setMessageActionError(error.message || 'Unable to delete message.');
      setMessageMenu(null);
    }
  };

  const handleReply = async () => {
    if (!reply.trim() || !activeConv) return;
    const timeLabel = formatTime12Hour(new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
    const currentReply = replyingTo ? {
      id: replyingTo.id,
      senderName: replyingTo.senderName,
      text: replyingTo.text,
      image: replyingTo.image ? '📷 Photo' : null
    } : null;

    const payload = {
      senderRole: 'admin',
      senderName: 'RRC Admin',
      customerPublicId: activeConv,   // links reply to this customer's thread
      text: reply.trim(),
      time: timeLabel,
      replyTo: currentReply,
    };

    setReply('');
    setReplyingTo(null);

    try {
      const response = await sendAdminInquiryReply(payload);
      setMessages((prev) => [...prev, response.message]);
    } catch {}
  };

  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64Str = reader.result;
      if (!activeConv) return;
      const timeLabel = formatTime12Hour(new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
      const currentReply = replyingTo ? {
        id: replyingTo.id,
        senderName: replyingTo.senderName,
        text: replyingTo.text,
        image: replyingTo.image ? '📷 Photo' : null
      } : null;

      const payload = {
        senderRole: 'admin',
        senderName: 'RRC Admin',
        customerPublicId: activeConv,
        text: '',
        image: base64Str,
        time: timeLabel,
        replyTo: currentReply,
      };

      setReplyingTo(null);

      try {
        const response = await sendAdminInquiryReply(payload);
        setMessages((prev) => [...prev, response.message]);
      } catch {}
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className={`admin-inquiries-shell ${isMobile ? 'mobile' : ''}`}>
      {/* Left panel: Conversation List */}
      <div className={`conv-panel ${isMobile && showChatView ? 'mobile-hidden' : ''}`}>
        <div className="conv-panel-header">
          <h2 className="conv-panel-title">Inquiries</h2>
          <span className={`conv-unread-total ${unreadCount === 0 ? 'hidden' : ''}`}>
            {unreadCount}
          </span>
        </div>

        <div className="conv-search-wrapper">
          <svg viewBox="0 0 24 24">
            <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
          </svg>
          <input
            className="conv-search-input"
            type="text"
            placeholder="Search conversation..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="conv-list">
          {displayedConversations.map((conv) => {
            const isUnread = unreadConversationIds.has(conv.id) && conv.id !== activeConv;
            const lastMsg = conv.messages[conv.messages.length - 1];
            const previewText = lastMsg
              ? (lastMsg.isDeleted ? 'This message is deleted' : lastMsg.text || '📷 Photo')
              : 'No messages yet';
            const previewTime = lastMsg ? lastMsg.time : '';

            return (
              <div
                key={conv.id}
                className={`conv-item ${isUnread ? 'unread' : ''} ${longPressConvId === conv.id ? 'long-pressed' : ''}`}
                onClick={() => { if (!longPressConvId) handleSelectConversation(conv.id); }}
                onMouseDown={(e) => handleConvPressStart(e, conv.id)}
                onMouseUp={handleConvPressEnd}
                onMouseLeave={handleConvPressEnd}
                onTouchStart={(e) => handleConvPressStart(e, conv.id)}
                onTouchEnd={handleConvPressEnd}
                onTouchCancel={handleConvPressEnd}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setLongPressConvId(conv.id);
                  setLongPressPos({ x: e.clientX, y: e.clientY });
                }}
              >
                <div className="conv-avatar">
                  {customerAvatars[conv.id]
                    ? <img src={customerAvatars[conv.id]} alt={conv.name} className="conv-avatar-img" />
                    : conv.name.substring(0, 2).toUpperCase()}
                  <span className={`online-dot ${customerOnlineStatus[conv.id] ? 'online' : 'offline'}`}></span>
                </div>
                <div className="conv-info">
                  <div className="conv-name">{conv.name}</div>
                  <div className="conv-preview">{previewText}</div>
                </div>
                <div className="conv-meta">
                  <div className="conv-time">{previewTime}</div>
                  {isUnread && <span className="conv-unread-badge">•</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right panel: Active Chat View */}
      <div className={`chat-panel ${isMobile && !showChatView ? 'mobile-hidden' : ''}`}>
        {activeConv ? (
          <div className="chat-active">
            <div className="chat-header">
              {isMobile && (
                <button className="mobile-back-btn" onClick={handleBackToList} title="Back to inbox">
                  <svg viewBox="0 0 24 24"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
                </button>
              )}
              {/* Avatar is clickable — tapping opens the info panel (Messenger-style) */}
              <div
                className="chat-header-avatar chat-header-avatar-btn"
                onClick={handleShowInfo}
                title="View profile"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && handleShowInfo()}
              >
                {customerAvatars[activeConv]
                  ? <img src={customerAvatars[activeConv]} alt={activeConversation?.name} className="msg-avatar-img" />
                  : (activeConversation?.name || '').substring(0, 2).toUpperCase()}
              </div>
              <div className="chat-header-info" onClick={isMobile ? handleShowInfo : undefined} style={isMobile ? { cursor: 'pointer' } : {}}>
                <div className="chat-header-name">{activeConversation?.name || activeConv}</div>
                <div className="chat-header-status">
                  <span className={`status-dot ${customerOnlineStatus[activeConv] ? 'online' : 'offline'}`}></span>
                  {customerOnlineStatus[activeConv] ? 'Online' : 'Offline'}
                </div>
              </div>
              <div className="chat-header-actions">
                {activeBookingRequest && (
                  <button
                    type="button"
                    className="chat-action-btn booking-icon"
                    title={`View ${activeBookingRequest.type === 'rent' ? 'Rent Request' : 'Booking'} ${activeBookingRequest.id}`}
                    onClick={() => navigate('/admin/requests', { state: { searchId: activeBookingRequest.id } })}
                  >
                    <svg viewBox="0 0 24 24">
                      <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z" />
                    </svg>
                  </button>
                )}
                <button className="chat-action-btn" title="Phone Call" type="button" onClick={handlePhoneCall}>
                  <svg viewBox="0 0 24 24">
                    <path d="M6.62 10.79a15.149 15.149 0 006.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
                  </svg>
                </button>
                <button className="chat-action-btn delete-icon" title="Delete Chat" onClick={() => handleDeleteConversation()}>
                  <svg viewBox="0 0 24 24">
                    <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
                  </svg>
                </button>
                <button className="chat-action-btn info-icon" title="Info" onClick={handleShowInfo}>
                  <svg viewBox="0 0 24 24">
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="chat-messages" ref={chatMessagesRef}>
              {messageActionError && <p className="message-action-error" role="alert">{messageActionError}</p>}
              {activeMessages.map((msg, index) => {
                const isOutgoing = msg.senderRole === 'admin' || msg.type === 'sent';
                const isReceiptImage = !isOutgoing && msg.image;
                const receiptRequestCode = requestCodeFromMessage(msg);
                const receiptRequest = receiptRequestCode
                  ? adminRequests.find((req) => String(req.id) === String(receiptRequestCode))
                  : activeBookingRequest;
                const receiptIsPaid = receiptRequest?.payment?.status === 'paid'
                  || receiptRequest?.billing?.downpaymentStatus === 'paid'
                  || receiptRequest?.billing?.downpaymentPaid === true
                  || receiptRequest?.billing?.paymentStatus === 'paid';
                const currentDateHeader = getMessageDateHeader(msg.createdAt, msg.time);
                const prevDateHeader = index > 0 ? getMessageDateHeader(activeMessages[index - 1].createdAt, activeMessages[index - 1].time) : null;
                const showDateHeader = currentDateHeader && currentDateHeader !== prevDateHeader;

                return (
                  <React.Fragment key={msg.id || index}>
                    {showDateHeader && (
                      <div className="date-separator">
                        <span>{currentDateHeader}</span>
                      </div>
                    )}
                    <div
                      id={`msg-${msg.id || index}`}
                      className={`msg-row ${isOutgoing ? 'outgoing' : 'incoming'} ${highlightedId === msg.id ? 'highlight-msg' : ''}`}
                      onTouchStart={(e) => handleTouchStart(e, msg.id || index)}
                      onTouchMove={handleTouchMove}
                      onTouchEnd={() => handleTouchEnd(msg)}
                      onContextMenu={(e) => handleMessageContextMenu(e, msg)}
                      style={
                        swipingMsgId === (msg.id || index) && touchCurrentX > 0
                          ? { transform: `translateX(${touchCurrentX}px)`, transition: 'none' }
                          : { transition: 'transform 0.2s ease' }
                      }
                    >
                      {!isOutgoing && (
                        <div className="msg-avatar">
                          {customerAvatars[msg.customerPublicId]
                            ? <img src={customerAvatars[msg.customerPublicId]} alt={msg.senderName} className="msg-avatar-img" />
                            : msg.senderName.substring(0, 2).toUpperCase()}
                        </div>
                      )}
                      {isOutgoing && !msg.isDeleted && (
                        <button
                          className="reply-trigger-btn"
                          title="Reply"
                          onClick={() => setReplyingTo(msg)}
                        >
                          <svg viewBox="0 0 24 24">
                            <path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z" />
                          </svg>
                        </button>
                      )}
                      <div className={`bubble ${msg.image ? 'image-bubble' : ''}`}>
                        {/* Quoted Reply Box */}
                        {!msg.isDeleted && msg.replyTo && (
                          <div
                            className="reply-quote-box"
                            onClick={() => msg.replyTo.id && scrollToMessage(msg.replyTo.id)}
                            title="Click to view original message"
                          >
                            <div className="reply-quote-name">{msg.replyTo.senderName}</div>
                            <div className="reply-quote-text">
                              {msg.replyTo.text || (msg.replyTo.image ? '📷 Photo' : 'Message')}
                            </div>
                          </div>
                        )}
                        {!msg.isDeleted && msg.originalText && (
                          <button
                            className="edited-indicator"
                            type="button"
                            onClick={() => setExpandedOriginalId((id) => id === msg.id ? null : msg.id)}
                          >
                            Edited
                          </button>
                        )}
                        {!msg.isDeleted && expandedOriginalId === msg.id && msg.originalText && (
                          <div className="original-message">{msg.originalText}</div>
                        )}
                        {msg.isDeleted
                          ? <div className="deleted-message-text">This message is deleted</div>
                          : <>
                            {msg.text && <div>{msg.text}</div>}
                          {msg.image && (
                          <button
                            type="button"
                            className="photo-thumbnail"
                            onClick={() => openPhotoViewer(msg.image, isReceiptImage ? receiptRequest : null)}
                            aria-label="View photo"
                          >
                            <img src={msg.image} alt="Attachment — click to enlarge" />
                          </button>
                          )}
                          </>}
                        <div className="bubble-meta">
                          <span className="bubble-time">{msg.time}</span>
                          {isOutgoing && <span className="read-tick">✓</span>}
                        </div>
                      </div>
                      {isOutgoing && !msg.isDeleted && !msg.image && msg.id && (
                        <button className="edit-message-btn" type="button" onClick={() => startEditing(msg)} title="Edit message">
                          Edit
                        </button>
                      )}
                      {!isOutgoing && !msg.isDeleted && (
                        <button
                          className="reply-trigger-btn"
                          title="Reply"
                          onClick={() => setReplyingTo(msg)}
                        >
                          <svg viewBox="0 0 24 24">
                            <path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z" />
                          </svg>
                        </button>
                      )}
                    </div>
                    {isReceiptImage && receiptRequest && receiptPromptMsgIndex !== index && (
                      <div className="receipt-prompt">
                        <span className="receipt-prompt-icon">🧾</span>
                        <span className="receipt-prompt-text">
                          {receiptIsPaid
                            ? 'Receipt reviewed — this downpayment is already marked as paid.'
                            : 'Receipt uploaded — mark this request as paid?'}
                        </span>
                        {!receiptIsPaid && (
                          <button
                            className="receipt-prompt-btn"
                            onClick={() => {
                              setReceiptPromptMsgIndex(index);
                              navigate('/admin/requests', { state: { searchId: receiptRequest.id } });
                            }}
                          >
                            Mark as Paid
                          </button>
                        )}
                        <button
                          className="receipt-prompt-dismiss"
                          title="Dismiss"
                          onClick={() => setReceiptPromptMsgIndex(index)}
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Reply Preview Bar above input bar */}
            {editingMessage && (
              <div className="reply-preview-bar edit-preview-bar">
                <div className="reply-preview-content">
                  <div className="reply-preview-title"><span>Editing message</span></div>
                  <div className="reply-preview-snippet">{editingMessage.text}</div>
                </div>
                <button className="reply-preview-close" onClick={cancelEditing} title="Cancel edit">&times;</button>
              </div>
            )}
            {replyingTo && !editingMessage && (
              <div className="reply-preview-bar">
                <div className="reply-preview-content">
                  <div className="reply-preview-title">
                    <svg viewBox="0 0 24 24">
                      <path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z" />
                    </svg>
                    <span>Replying to {replyingTo.senderName}</span>
                  </div>
                  <div className="reply-preview-snippet">
                    {replyingTo.text || (replyingTo.image ? '📷 Photo' : 'Message')}
                  </div>
                </div>
                <button className="reply-preview-close" onClick={() => setReplyingTo(null)} title="Cancel reply">&times;</button>
              </div>
            )}

            <div className="chat-input-bar">
              <input
                type="file"
                ref={fileInputRef}
                style={{ display: 'none' }}
                accept="image/*"
                onChange={handleImageChange}
              />
              <div className="attach-btn" title="Attach Image" onClick={() => fileInputRef.current.click()}>
                <svg viewBox="0 0 24 24">
                  <path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z" />
                </svg>
              </div>
              <input
                className="chat-input"
                type="text"
                placeholder={editingMessage ? 'Edit your message...' : 'Type your message...'}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    editingMessage ? handleEdit() : handleReply();
                  }
                }}
              />
              <button className="send-btn" onClick={editingMessage ? handleEdit : handleReply} title={editingMessage ? 'Save Edit' : 'Send Message'}>
                <svg viewBox="0 0 24 24">
                  <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                </svg>
              </button>
            </div>
          </div>
        ) : (
          <div className="chat-empty">
            <svg viewBox="0 0 24 24">
              <path d="M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 9h12v2H6V9zm8 5H6v-2h8v2zm4-6H6V6h12v2z" />
            </svg>
            <p>Select a conversation to start messaging</p>
          </div>
        )}
      </div>
      {/* Long-press context menu for conversation items */}
      {longPressConvId && (
        <div
          className="conv-context-overlay"
          onClick={() => setLongPressConvId(null)}
        >
          <div
            className="conv-context-menu"
            style={{
              top: Math.min(longPressPos.y, window.innerHeight - 120),
              left: Math.min(longPressPos.x, window.innerWidth - 180),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="conv-context-item conv-context-delete"
              onClick={handleConvLongPressDelete}
            >
              <svg viewBox="0 0 24 24">
                <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>
              </svg>
              Delete Conversation
            </button>
            <button
              className="conv-context-item"
              onClick={() => { setLongPressConvId(null); handleSelectConversation(longPressConvId); }}
            >
              <svg viewBox="0 0 24 24">
                <path d="M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/>
              </svg>
              Open Chat
            </button>
            <button
              className="conv-context-item conv-context-cancel"
              onClick={() => setLongPressConvId(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {messageMenu && (
        <div className="message-menu-overlay" onClick={() => setMessageMenu(null)}>
          <div
            className="message-menu"
            style={{ top: Math.min(messageMenu.y, window.innerHeight - 160), left: Math.min(messageMenu.x, window.innerWidth - 150) }}
            onClick={(e) => e.stopPropagation()}
          >
            {!messageMenu.message.isDeleted && (
              <button type="button" onClick={() => { setReplyingTo(messageMenu.message); setMessageMenu(null); }}>Reply</button>
            )}
            {messageMenu.message.senderRole === 'admin' && !messageMenu.message.isDeleted && !messageMenu.message.image && messageMenu.message.id && (
              <button type="button" onClick={() => { startEditing(messageMenu.message); setMessageMenu(null); }}>Edit</button>
            )}
            {messageMenu.message.senderRole === 'admin' && !messageMenu.message.isDeleted && messageMenu.message.id && (
              <button type="button" onClick={() => handleDeleteMessage(messageMenu.message)}>Delete</button>
            )}
          </div>
        </div>
      )}
      {photoViewer && (
        <div className="photo-viewer-overlay" onClick={() => setPhotoViewer(null)}>
          <section
            className="photo-viewer"
            role="dialog"
            aria-modal="true"
            aria-label="Photo viewer"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="photo-viewer-header">
              <div className="photo-viewer-title">
                <strong>{photoRequest ? `Receipt${photoRequest.id ? ` — ${photoRequest.id}` : ''}` : 'Photo'}</strong>
                <span>Use zoom controls to inspect image details</span>
              </div>
              <button type="button" className="photo-viewer-close" onClick={() => setPhotoViewer(null)} aria-label="Close photo viewer">
                &times;
              </button>
            </header>
            <div className="photo-viewer-tools">
              <div className="photo-zoom-controls" aria-label="Image zoom controls">
                <button type="button" onClick={() => setPhotoZoom((zoom) => Math.max(0.5, zoom - 0.25))} disabled={photoZoom <= 0.5} aria-label="Zoom out">−</button>
                <span>{Math.round(photoZoom * 100)}%</span>
                <button type="button" onClick={() => setPhotoZoom((zoom) => Math.min(4, zoom + 0.25))} disabled={photoZoom >= 4} aria-label="Zoom in">+</button>
                <button type="button" className="photo-zoom-reset" onClick={() => setPhotoZoom(1)}>Fit</button>
              </div>
              <div className="photo-viewer-actions">
                {photoViewer.image.startsWith('data:image/') && (
                  <a
                    className="photo-download-btn"
                    href={photoViewer.image}
                    download={`receipt-${photoRequest?.id || 'image'}.${photoViewer.image.slice(11).split(/[;,]/)[0].replace('jpeg', 'jpg') || 'jpg'}`}
                  >
                    Download
                  </a>
                )}
                {photoRequest && ['approved', 'awaitingpayment'].includes(String(photoRequest.status).toLowerCase()) && !photoRequestIsPaid && (
                  <button
                    type="button"
                    className="photo-mark-paid-btn"
                    onClick={markPhotoRequestPaid}
                    disabled={photoActionLoading}
                  >
                    {photoActionLoading ? 'Saving…' : 'Mark as Paid'}
                  </button>
                )}
                {photoRequestIsPaid && <span className="photo-paid-status">Downpayment marked as paid</span>}
              </div>
            </div>
            {photoActionError && <p className="photo-viewer-error" role="alert">{photoActionError}</p>}
            <div className="photo-viewer-stage" ref={photoStageRef}>
              <img
                src={photoViewer.image}
                alt="Enlarged attachment"
                onLoad={(event) => {
                  const { naturalWidth, naturalHeight } = event.currentTarget;
                  const stage = photoStageRef.current;
                  const maxWidth = Math.max(1, (stage?.clientWidth || window.innerWidth) - 48);
                  const maxHeight = Math.max(1, (stage?.clientHeight || window.innerHeight) - 48);
                  setPhotoImageSize({ width: naturalWidth, height: naturalHeight });
                  setPhotoBaseScale(Math.min(maxWidth / naturalWidth, maxHeight / naturalHeight, 1));
                }}
                style={photoImageSize ? {
                  width: `${photoImageSize.width * photoBaseScale * photoZoom}px`,
                  height: `${photoImageSize.height * photoBaseScale * photoZoom}px`,
                } : undefined}
              />
            </div>
          </section>
        </div>
      )}
      {showInfo && (
        <div className="info-modal" onClick={() => setShowInfo(false)}>
          <div className="info-panel" onClick={(e) => e.stopPropagation()}>
            <button className="info-close" onClick={() => setShowInfo(false)}>✕</button>
            {infoLoading ? (
              <div className="info-loading">Loading...</div>
            ) : infoData ? (
              <div className="info-body">
                <div className="info-avatar">
                  {customerAvatars[activeConv]
                    ? <img src={customerAvatars[activeConv]} alt={infoData.username} className="msg-avatar-img" />
                    : (infoData.username || infoData.id || '').substring(0, 2).toUpperCase()}
                </div>
                <div className="info-rows">
                  <div><strong>Name:</strong> {infoData.username || '—'}</div>
                  <div><strong>ID:</strong> {infoData.id || infoData.public_id || activeConv}</div>
                  <div><strong>Email:</strong> {infoData.email || '—'}</div>
                  <div><strong>Phone:</strong> {infoData.phone || '—'}</div>
                  {activeBookingRequest && (
                    <div>
                      <strong>Request:</strong>{' '}
                      <button
                        type="button"
                        className="chat-request-link"
                        onClick={() => {
                          setShowInfo(false);
                          navigate('/admin/requests', { state: { searchId: activeBookingRequest.id } });
                        }}
                      >
                        <span className="chat-request-badge">Open</span>
                        <span>{activeBookingRequest.id}</span>
                      </button>
                    </div>
                  )}
                </div>
                {/* Delete conversation — always accessible from info panel */}
                <button className="info-delete-btn" onClick={() => { setShowInfo(false); handleDeleteConversation(); }}>
                  <svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                  Delete Conversation
                </button>
              </div>
            ) : (
              <div className="info-body">
                <div className="info-avatar">
                  {(activeConversation?.name || activeConv || 'CU').substring(0, 2).toUpperCase()}
                </div>
                <div className="info-rows">
                  <div><strong>Customer ID:</strong> {activeConv}</div>
                  <div style={{ color: '#777', fontStyle: 'italic', fontSize: '13px', margin: '8px 0' }}>No additional profile information available.</div>
                </div>
                <button className="info-delete-btn" onClick={() => { setShowInfo(false); handleDeleteConversation(); }}>
                  <svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                  Delete Conversation
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
