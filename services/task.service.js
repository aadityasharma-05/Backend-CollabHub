import mongoose from 'mongoose';
import Task, { TASK_PRIORITIES, TASK_STATUSES } from '../models/task.model.js';
import { httpError } from './permissions.js';

const POPULATE = [
    { path: 'assignee', select: 'email name' },
    { path: 'createdBy', select: 'email name' },
];

const isMember = (project, userId) => project.users.some((u) => String(u) === String(userId));

function clean(input, project, { partial }) {
    const out = {};
    if (!partial || input.title !== undefined) {
        const title = String(input.title ?? '').trim();
        if (!title) throw httpError(400, 'Task title is required');
        out.title = title.slice(0, 200);
    }
    if (input.notes !== undefined) out.notes = String(input.notes).trim().slice(0, 2000);
    if (input.status !== undefined) {
        if (!TASK_STATUSES.includes(input.status)) throw httpError(400, 'Invalid status');
        out.status = input.status;
        out.completedAt = input.status === 'done' ? new Date() : null;
    }
    if (input.priority !== undefined) {
        if (!TASK_PRIORITIES.includes(input.priority)) throw httpError(400, 'Invalid priority');
        out.priority = input.priority;
    }
    if (input.assignee !== undefined) {
        if (input.assignee === null || input.assignee === '') out.assignee = null;
        else if (!mongoose.Types.ObjectId.isValid(input.assignee) || !isMember(project, input.assignee)) {
            throw httpError(400, 'Assignee must be a room member');
        } else out.assignee = input.assignee;
    }
    if (input.dueDate !== undefined) {
        if (!input.dueDate) out.dueDate = null;
        else {
            const d = new Date(input.dueDate);
            if (Number.isNaN(d.getTime())) throw httpError(400, 'Invalid due date');
            out.dueDate = d;
        }
    }
    return out;
}

export const listTasks = (projectId) => Task.find({ projectId }).populate(POPULATE).sort({ createdAt: -1 }).lean();

export const createTasks = async ({ project, userId, tasks, source = 'manual', messageId = null }) => {
    if (!Array.isArray(tasks) || !tasks.length) throw httpError(400, 'Nothing to add');
    if (tasks.length > 20) throw httpError(400, 'Add at most 20 tasks at once');
    const docs = tasks.map((t) => ({
        ...clean(t, project, { partial: false }),
        projectId: project._id,
        createdBy: userId,
        source,
        messageId: messageId && mongoose.Types.ObjectId.isValid(messageId) ? messageId : null,
    }));
    const created = await Task.insertMany(docs);
    return Task.find({ _id: { $in: created.map((t) => t._id) } }).populate(POPULATE).lean();
};

export const updateTask = async ({ project, taskId, input }) => {
    if (!mongoose.Types.ObjectId.isValid(taskId)) throw httpError(400, 'Invalid taskId');
    const task = await Task.findOneAndUpdate(
        { _id: taskId, projectId: project._id },
        { $set: clean(input, project, { partial: true }) },
        { new: true },
    ).populate(POPULATE).lean();
    if (!task) throw httpError(404, 'Task not found');
    return task;
};

export const deleteTask = async ({ project, taskId }) => {
    if (!mongoose.Types.ObjectId.isValid(taskId)) throw httpError(400, 'Invalid taskId');
    const res = await Task.deleteOne({ _id: taskId, projectId: project._id });
    if (!res.deletedCount) throw httpError(404, 'Task not found');
};
