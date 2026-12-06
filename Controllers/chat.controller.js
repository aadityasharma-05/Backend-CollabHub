import { validationResult } from 'express-validator';
import * as chatService from '../services/chat.service.js';
import { can } from '../services/permissions.js';
import { emitToRoom } from '../realtime.js';

const toInt = (value, fallback, max) => {
    const n = parseInt(value, 10);
    if (Number.isNaN(n) || n < 0) return fallback;
    return max ? Math.min(n, max) : n;
};

// All routes run after authUser + requireProjectMember (req.project, req.role).
const handle = (fn) => async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ error: errors.array()[0].msg, errors: errors.array() });
    }
    try {
        await fn(req, res);
    } catch (err) {
        if (!err.status) console.error('Chat error:', err);
        res.status(err.status || 500).json({ error: err.message || 'Something went wrong' });
    }
};

const updated = (req, message) => emitToRoom(req.params.projectId, 'message-updated', message);

export const getChatMessages = handle(async (req, res) => {
    const result = await chatService.getChatRoomMessages(
        req.params.projectId,
        toInt(req.query.limit, 50, 200),
        toInt(req.query.skip, 0),
    );
    res.status(200).json(result);
});

export const addMessage = handle(async (req, res) => {
    const message = await chatService.addMessageToRoom(req.params.projectId, req.user._id, req.body.message, {
        replyTo: req.body.replyTo,
    });
    emitToRoom(req.params.projectId, 'project-message', message);
    res.status(201).json({ message });
});

export const searchMessages = handle(async (req, res) => {
    const results = await chatService.searchMessages(req.params.projectId, String(req.query.q || ''));
    res.status(200).json({ results });
});

export const getPinned = handle(async (req, res) => {
    res.status(200).json({ messages: await chatService.getPinnedMessages(req.params.projectId) });
});

export const editMessage = handle(async (req, res) => {
    const message = await chatService.editMessage({
        projectId: req.params.projectId, messageId: req.params.messageId, userId: req.user._id, text: req.body.message,
    });
    updated(req, message);
    res.status(200).json({ message });
});

export const deleteMessage = handle(async (req, res) => {
    const message = await chatService.deleteMessage({
        projectId: req.params.projectId,
        messageId: req.params.messageId,
        userId: req.user._id,
        canModerate: can(req.role, 'chat:moderate'),
    });
    updated(req, message);
    res.status(200).json({ message });
});

export const react = handle(async (req, res) => {
    const message = await chatService.toggleReaction({
        projectId: req.params.projectId, messageId: req.params.messageId, userId: req.user._id, emoji: req.body.emoji,
    });
    updated(req, message);
    res.status(200).json({ message });
});

export const pin = handle(async (req, res) => {
    const message = await chatService.setPinned({
        projectId: req.params.projectId, messageId: req.params.messageId, userId: req.user._id, pinned: Boolean(req.body.pinned),
    });
    updated(req, message);
    res.status(200).json({ message });
});

export const clearChat = handle(async (req, res) => {
    await chatService.clearChatRoom(req.params.projectId);
    const notice = await chatService.addSystemMessage(req.params.projectId, `${req.user.name || req.user.email} cleared the chat history`);
    emitToRoom(req.params.projectId, 'chat-cleared', { notice });
    res.status(200).json({ message: 'Chat cleared successfully' });
});
