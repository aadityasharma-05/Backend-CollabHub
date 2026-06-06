import { validationResult } from 'express-validator';
import * as chatService from '../services/chat.service.js';

export const getChatMessages = async (req, res) => {
    try {
        const { projectId } = req.params;
        const { limit = 50, skip = 0 } = req.query;
        
        const messages = await chatService.getChatRoomMessages(
            projectId,
            parseInt(limit),
            parseInt(skip)
        );
        
        return res.status(200).json(messages);
    } catch (error) {
        console.error('Error fetching chat messages:', error);
        return res.status(500).json({ error: error.message });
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
        
        const result = await chatService.addMessageToRoom(
            projectId,
            req.user._id,
            message
        );
        
        return res.status(201).json(result);
    } catch (error) {
        console.error('Error adding message:', error);
        return res.status(500).json({ error: error.message });
    }
};

export const clearChat = async (req, res) => {
    try {
        const { projectId } = req.params;
        
        const result = await chatService.clearChatRoom(projectId);
        
        return res.status(200).json({
            message: 'Chat cleared successfully',
            chatRoom: result,
        });
    } catch (error) {
        console.error('Error clearing chat:', error);
        return res.status(500).json({ error: error.message });
    }
};
