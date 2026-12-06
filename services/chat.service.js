import mongoose from 'mongoose';
import ChatRoom from '../models/chatRoom.model.js';
import Project from '../models/project.model.js';
import { httpError } from './permissions.js';

export const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '✅'];
const AI_SENDER = { _id: 'ai', email: 'AI', name: 'AI Assistant' };
const snippetOf = (text = '', n = 140) => (text.length > n ? `${text.slice(0, n).trim()}…` : text);

const userLabel = (u) => u?.name || u?.email || 'member';

// One consistent shape for every message the API or socket returns.
export function serializeMessage(msg) {
    const m = typeof msg.toObject === 'function' ? msg.toObject() : msg;
    const type = m.type || (m.isAI ? 'ai' : 'user');
    const base = {
        _id: String(m._id),
        type,
        message: m.deleted ? '' : m.message,
        timestamp: m.timestamp,
        editedAt: m.editedAt || null,
        deleted: Boolean(m.deleted),
        pinned: Boolean(m.pinned),
        replyTo: m.replyTo?.messageId ? { ...m.replyTo, messageId: String(m.replyTo.messageId) } : null,
        reactions: (m.reactions || []).filter((r) => r.users?.length)
            .map((r) => ({ emoji: r.emoji, users: r.users.map((u) => String(u?._id ?? u)) })),
    };
    if (type === 'ai') {
        return { ...base, isAI: true, sender: AI_SENDER, route: m.route || null, sources: m.sources || [] };
    }
    if (type === 'system') {
        return { ...base, sender: null };
    }
    const s = m.sender;
    return {
        ...base,
        sender: s && typeof s === 'object' && s.email
            ? { _id: String(s._id), email: s.email, name: s.name || '' }
            : { _id: String(s?._id ?? s ?? ''), email: 'Former member', name: '' },
    };
}

export const getOrCreateChatRoom = async (projectId) => {
    let chatRoom = await ChatRoom.findOne({ projectId });
    if (!chatRoom) {
        try {
            chatRoom = await ChatRoom.create({ projectId, messages: [] });
        } catch (err) {
            if (err.code !== 11000) throw err;
            chatRoom = await ChatRoom.findOne({ projectId }); // created concurrently
        }
    }
    return chatRoom;
};

const touchProject = (projectId) => Project.updateOne({ _id: projectId }, { $set: { lastActivityAt: new Date() } }).catch(() => {});

async function buildReply(projectId, replyToId) {
    if (!replyToId || !mongoose.Types.ObjectId.isValid(replyToId)) return undefined;
    const room = await ChatRoom.findOne({ projectId, 'messages._id': replyToId }, { 'messages.$': 1 })
        .populate('messages.sender', 'email name').lean();
    const target = room?.messages?.[0];
    if (!target || target.deleted) return undefined;
    const label = target.type === 'ai' || target.isAI ? 'AI Assistant' : userLabel(target.sender);
    return { messageId: target._id, senderLabel: label, snippet: snippetOf(target.message) };
}

/**
 * Adds a message and returns it serialized (with _id, populated sender).
 * senderId: a user id, 'ai' or 'system'.
 */
export const addMessageToRoom = async (projectId, senderId, message, meta = {}) => {
    const type = senderId === 'ai' ? 'ai' : senderId === 'system' ? 'system' : 'user';
    const doc = {
        _id: new mongoose.Types.ObjectId(),
        type,
        sender: type === 'user' ? senderId : null,
        isAI: type === 'ai',
        message,
        timestamp: new Date(),
    };
    if (type === 'ai' && meta.route) doc.route = meta.route;
    if (type === 'ai' && meta.sources?.length) doc.sources = meta.sources;
    const reply = await buildReply(projectId, meta.replyTo);
    if (reply) doc.replyTo = reply;

    await getOrCreateChatRoom(projectId);
    await ChatRoom.updateOne({ projectId }, { $push: { messages: doc } });
    touchProject(projectId);

    if (type === 'user') {
        const room = await ChatRoom.findOne({ projectId, 'messages._id': doc._id }, { 'messages.$': 1 })
            .populate('messages.sender', 'email name').lean();
        return serializeMessage(room.messages[0]);
    }
    return serializeMessage(doc);
};

export const addSystemMessage = (projectId, text) => addMessageToRoom(projectId, 'system', text);

export const getChatRoomMessages = async (projectId, limit = 50, skip = 0) => {
    const chatRoom = await ChatRoom.findOne({ projectId })
        .populate('messages.sender', 'email name _id')
        .lean();

    if (!chatRoom) {
        return { projectId, messages: [], total: 0, hasMore: false };
    }

    const all = chatRoom.messages;
    const end = Math.max(0, all.length - skip);
    const start = Math.max(0, end - limit);
    return {
        projectId,
        messages: all.slice(start, end).map(serializeMessage),
        total: all.length,
        hasMore: start > 0,
    };
};

async function loadMessage(projectId, messageId) {
    if (!mongoose.Types.ObjectId.isValid(messageId)) throw httpError(400, 'Invalid messageId');
    const room = await ChatRoom.findOne({ projectId, 'messages._id': messageId }, { 'messages.$': 1 }).lean();
    const msg = room?.messages?.[0];
    if (!msg) throw httpError(404, 'Message not found');
    return msg;
}

async function reload(projectId, messageId) {
    const room = await ChatRoom.findOne({ projectId, 'messages._id': messageId }, { 'messages.$': 1 })
        .populate('messages.sender', 'email name').lean();
    return serializeMessage(room.messages[0]);
}

export const editMessage = async ({ projectId, messageId, userId, text }) => {
    const msg = await loadMessage(projectId, messageId);
    if (msg.deleted) throw httpError(400, 'This message was deleted');
    if (String(msg.sender) !== String(userId)) throw httpError(403, 'You can only edit your own messages');
    await ChatRoom.updateOne(
        { projectId, 'messages._id': messageId },
        { $set: { 'messages.$.message': text, 'messages.$.editedAt': new Date() } },
    );
    return reload(projectId, messageId);
};

export const deleteMessage = async ({ projectId, messageId, userId, canModerate }) => {
    const msg = await loadMessage(projectId, messageId);
    const isOwn = msg.sender && String(msg.sender) === String(userId);
    if (!isOwn && !canModerate) throw httpError(403, 'You can only delete your own messages');
    await ChatRoom.updateOne(
        { projectId, 'messages._id': messageId },
        {
            $set: { 'messages.$.deleted': true, 'messages.$.message': '[deleted]', 'messages.$.pinned': false },
            $unset: { 'messages.$.sources': '', 'messages.$.reactions': '' },
        },
    );
    return reload(projectId, messageId);
};

export const toggleReaction = async ({ projectId, messageId, userId, emoji }) => {
    if (!ALLOWED_REACTIONS.includes(emoji)) throw httpError(400, 'Unsupported reaction');
    const msg = await loadMessage(projectId, messageId);
    if (msg.deleted) throw httpError(400, 'This message was deleted');
    const reactions = (msg.reactions || []).map((r) => ({ emoji: r.emoji, users: r.users.map(String) }));
    let entry = reactions.find((r) => r.emoji === emoji);
    if (!entry) {
        entry = { emoji, users: [] };
        reactions.push(entry);
    }
    const uid = String(userId);
    entry.users = entry.users.includes(uid) ? entry.users.filter((u) => u !== uid) : [...entry.users, uid];
    await ChatRoom.updateOne(
        { projectId, 'messages._id': messageId },
        { $set: { 'messages.$.reactions': reactions.filter((r) => r.users.length) } },
    );
    return reload(projectId, messageId);
};

export const setPinned = async ({ projectId, messageId, userId, pinned }) => {
    const msg = await loadMessage(projectId, messageId);
    if (msg.deleted) throw httpError(400, 'This message was deleted');
    await ChatRoom.updateOne(
        { projectId, 'messages._id': messageId },
        pinned
            ? { $set: { 'messages.$.pinned': true, 'messages.$.pinnedBy': userId } }
            : { $set: { 'messages.$.pinned': false }, $unset: { 'messages.$.pinnedBy': '' } },
    );
    return reload(projectId, messageId);
};

export const getPinnedMessages = async (projectId) => {
    const room = await ChatRoom.findOne({ projectId }).populate('messages.sender', 'email name').lean();
    return (room?.messages || []).filter((m) => m.pinned && !m.deleted).map(serializeMessage).reverse();
};

export const searchMessages = async (projectId, query, limit = 30) => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const room = await ChatRoom.findOne({ projectId }).populate('messages.sender', 'email name').lean();
    return (room?.messages || [])
        .filter((m) => !m.deleted && m.type !== 'system'
            && (m.message.toLowerCase().includes(q) || (m.sender?.email || '').includes(q)))
        .slice(-limit)
        .reverse()
        .map(serializeMessage);
};

export const recentTranscript = async (projectId, count = 60) => {
    const room = await ChatRoom.findOne({ projectId }).populate('messages.sender', 'email name').lean();
    return (room?.messages || [])
        .filter((m) => !m.deleted && m.type !== 'system')
        .slice(-count)
        .map((m) => ({
            who: m.type === 'ai' || m.isAI ? 'AI' : userLabel(m.sender),
            text: m.message.slice(0, 800),
            at: m.timestamp,
        }));
};

export const clearChatRoom = async (projectId) => {
    return await ChatRoom.findOneAndUpdate(
        { projectId },
        { messages: [] },
        { new: true }
    );
};
