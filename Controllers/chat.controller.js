import { validationResult } from 'express-validator';
import mongoose from 'mongoose';
import * as chatService from '../services/chat.service.js';
import Project from '../models/project.model.js';

const assertMember = async (projectId, userId) => {
    if (!mongoose.Types.ObjectId.isValid(projectId)) {
        const err = new Error('Invalid projectId');
        err.status = 400;
        throw err;
    }
    const project = await Project.exists({ _id: projectId, users: userId });
    if (!project) {
        const err = new Error('Project not found');
        err.status = 404;
        throw err;
    }
};

const toInt = (value, fallback, max) => {
    const n = parseInt(value, 10);
    if (Number.isNaN(n) || n < 0) return fallback;
    return max ? Math.min(n, max) : n;
};

export const getChatMessages = async (req, res) => {
    try {
        const { projectId } = req.params;
        await assertMember(projectId, req.user._id);

        const messages = await chatService.getChatRoomMessages(
            projectId,
            toInt(req.query.limit, 50, 200),
            toInt(req.query.skip, 0)
        );
        
        return res.status(200).json(messages);
    } catch (error) {
        console.error('Error fetching chat messages:', error);
        return res.status(error.status || 500).json({ error: error.message });
    }
};

export const addMessage = async (req, res) => {
    const errors = validationResult(req);
    
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    
    try {
        const { projectId } = req.params;
        const { message } = req.body;
        await assertMember(projectId, req.user._id);

        const result = await chatService.addMessageToRoom(
            projectId,
            req.user._id,
            message
        );
        
        return res.status(201).json(result);
    } catch (error) {
        console.error('Error adding message:', error);
        return res.status(error.status || 500).json({ error: error.message });
    }
};

export const clearChat = async (req, res) => {
    try {
        const { projectId } = req.params;
        await assertMember(projectId, req.user._id);

        const result = await chatService.clearChatRoom(projectId);
        
        return res.status(200).json({
            message: 'Chat cleared successfully',
            chatRoom: result,
        });
    } catch (error) {
        console.error('Error clearing chat:', error);
        return res.status(error.status || 500).json({ error: error.message });
    }
};
