import { Router } from 'express';
import { authUser } from '../middleware/auth.js';
import { requireProjectMember, requirePermission } from '../middleware/projectAccess.js';
import * as tasks from '../services/task.service.js';
import { emitToRoom } from '../realtime.js';

const router = Router();
const member = [authUser, requireProjectMember];

const handle = (fn) => async (req, res) => {
    try {
        await fn(req, res);
    } catch (err) {
        if (!err.status) console.error('Task error:', err);
        res.status(err.status || 500).json({ error: err.message || 'Something went wrong' });
    }
};

router.get('/:projectId', ...member, requirePermission('tasks:read'), handle(async (req, res) => {
    res.status(200).json({ tasks: await tasks.listTasks(req.project._id) });
}));

// Body: { title, ... } for one task or { tasks: [...], source, messageId } for several.
router.post('/:projectId', ...member, requirePermission('tasks:write'), handle(async (req, res) => {
    const list = Array.isArray(req.body.tasks) ? req.body.tasks : [req.body];
    const source = ['manual', 'ai', 'message'].includes(req.body.source) ? req.body.source : 'manual';
    const created = await tasks.createTasks({
        project: req.project, userId: req.user._id, tasks: list, source, messageId: req.body.messageId,
    });
    emitToRoom(req.project._id, 'tasks-updated', { action: 'created', tasks: created });
    res.status(201).json({ tasks: created });
}));

router.patch('/:projectId/:taskId', ...member, requirePermission('tasks:write'), handle(async (req, res) => {
    const task = await tasks.updateTask({ project: req.project, taskId: req.params.taskId, input: req.body });
    emitToRoom(req.project._id, 'tasks-updated', { action: 'updated', task });
    res.status(200).json({ task });
}));

router.delete('/:projectId/:taskId', ...member, requirePermission('tasks:write'), handle(async (req, res) => {
    await tasks.deleteTask({ project: req.project, taskId: req.params.taskId });
    emitToRoom(req.project._id, 'tasks-updated', { action: 'deleted', taskId: req.params.taskId });
    res.status(200).json({ message: 'Task deleted' });
}));

export default router;
