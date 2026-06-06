import { Router } from 'express';
import { body } from 'express-validator';
import * as chatController from '../Controllers/chat.controller.js';
import * as authMiddleware from '../middleware/auth.js';

const router = Router();

// Get all messages for a project/chat room
router.get('/:projectId', 
    authMiddleware.authUser,
    chatController.getChatMessages
);

// Add a message to a project's chat room
router.post('/:projectId', 
    authMiddleware.authUser,
    body('message')
        .trim()
        .notEmpty()
        .withMessage('Message cannot be empty'),
    chatController.addMessage
);

// Clear chat history (optional - for project owner only)
router.delete('/:projectId', 
    authMiddleware.authUser,
    chatController.clearChat
);

export default router;
