import mongoose from 'mongoose';

export const TASK_STATUSES = ['todo', 'doing', 'done'];
export const TASK_PRIORITIES = ['low', 'medium', 'high'];

const taskSchema = new mongoose.Schema({
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'project', required: true, index: true },
    title: { type: String, required: true, trim: true, maxLength: 200 },
    notes: { type: String, trim: true, default: '', maxLength: 2000 },
    status: { type: String, enum: TASK_STATUSES, default: 'todo' },
    priority: { type: String, enum: TASK_PRIORITIES, default: 'medium' },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    dueDate: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // manual: typed by a member · ai: accepted from "extract tasks" · message: created from a chat message
    source: { type: String, enum: ['manual', 'ai', 'message'], default: 'manual' },
    messageId: { type: mongoose.Schema.Types.ObjectId, default: null },
    completedAt: { type: Date, default: null },
}, { timestamps: true });

taskSchema.index({ projectId: 1, status: 1, createdAt: -1 });

const Task = mongoose.model('Task', taskSchema);
export default Task;
