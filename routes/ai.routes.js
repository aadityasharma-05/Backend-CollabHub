import { Router } from 'express';
import { body } from 'express-validator';
import { validationResult } from 'express-validator';
import { authUser } from '../middleware/auth.js';
import { requireProjectMember, requirePermission } from '../middleware/projectAccess.js';
import { summarizeRoom, extractTasks, rewriteMessage, REWRITE_TONES } from '../services/ai.tools.js';
import { chatConfig } from '../services/ai.service.js';
import User from '../models/user.models.js';

const router = Router();
const member = [authUser, requireProjectMember];

const handle = (fn) => async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });
    try {
        await fn(req, res);
    } catch (err) {
        if (!err.status) console.error('AI tool error:', err);
        res.status(err.status || 500).json({ error: err.message || 'Something went wrong' });
    }
};

// Lets the UI hide AI buttons when no model is configured.
router.get('/:projectId/status', ...member, (req, res) => {
    res.status(200).json({ enabled: Boolean(chatConfig()), tones: REWRITE_TONES });
});

// Private "catch me up" summary for the person who asked (viewers included).
router.post('/:projectId/summary', ...member, handle(async (req, res) => {
    res.status(200).json(await summarizeRoom(req.project._id));
}));

router.post('/:projectId/extract-tasks', ...member, requirePermission('tasks:write'), handle(async (req, res) => {
    const members = await User.find({ _id: { $in: req.project.users } }).select('email').lean();
    res.status(200).json(await extractTasks(req.project._id, members));
}));

router.post('/:projectId/rewrite', ...member, requirePermission('chat:send'),
    body('text').isString().trim().isLength({ min: 2, max: 4000 }).withMessage('Write something first'),
    body('tone').optional().isIn(REWRITE_TONES).withMessage('Unknown tone'),
    handle(async (req, res) => {
        res.status(200).json(await rewriteMessage(req.body.text, req.body.tone || 'clearer'));
    }));

export default router;
