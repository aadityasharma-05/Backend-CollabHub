import { Router } from 'express';
import { body } from 'express-validator';
import * as chatController from '../Controllers/chat.controller.js';
import { authUser } from '../middleware/auth.js';
import { requireProjectMember, requirePermission } from '../middleware/projectAccess.js';

const router = Router();
const member = [authUser, requireProjectMember];
const text = body('message').isString().trim().isLength({ min: 1, max: 8000 }).withMessage('Message must be 1-8000 characters');

router.get('/:projectId', ...member, chatController.getChatMessages);
router.get('/:projectId/search', ...member, chatController.searchMessages);
router.get('/:projectId/pinned', ...member, chatController.getPinned);
router.post('/:projectId', ...member, requirePermission('chat:send'), text, chatController.addMessage);

router.patch('/:projectId/messages/:messageId', ...member, requirePermission('chat:send'), text, chatController.editMessage);
router.delete('/:projectId/messages/:messageId', ...member, requirePermission('chat:send'), chatController.deleteMessage);
router.post('/:projectId/messages/:messageId/reactions', ...member, requirePermission('chat:react'),
    body('emoji').isString().withMessage('Choose a reaction'), chatController.react);
router.put('/:projectId/messages/:messageId/pin', ...member, requirePermission('chat:pin'),
    body('pinned').isBoolean(), chatController.pin);

router.delete('/:projectId', ...member, requirePermission('chat:clear'), chatController.clearChat);

export default router;
