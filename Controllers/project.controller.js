import { validationResult } from 'express-validator';
import * as projects from '../services/project.service.js';
import { addSystemMessage } from '../services/chat.service.js';
import { emitToRoom, kickFromRoom } from '../realtime.js';

const label = (u) => u?.name || u?.email || 'someone';
const ROLE_WORD = { admin: 'an admin', member: 'a member', viewer: 'a viewer' };

const handle = (fn) => async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ error: errors.array()[0].msg, errors: errors.array() });
    }
    try {
        await fn(req, res);
    } catch (err) {
        if (!err.status) console.error(err);
        res.status(err.status || 500).json({ error: err.message || 'Something went wrong' });
    }
};

// Posts a system notice in the room and tells connected members to refresh room details.
async function announce(projectId, text) {
    if (text) {
        const msg = await addSystemMessage(projectId, text).catch(() => null);
        if (msg) emitToRoom(projectId, 'project-message', msg);
    }
    emitToRoom(projectId, 'room-updated', { projectId: String(projectId) });
}

export const createProject = handle(async (req, res) => {
    const { name, description } = req.body;
    const project = await projects.createProject({ name, description, userId: req.user._id });
    await addSystemMessage(project._id, `${label(req.user)} created the room`).catch(() => {});
    res.status(201).json(project);
});

export const getAllProjects = handle(async (req, res) => {
    const list = await projects.getAllProjectByUserId({ userId: req.user._id, search: String(req.query.search || '') });
    res.status(200).json({ projects: list });
});

export const getProjectByIdd = handle(async (req, res) => {
    const project = await projects.getProjectById({ projectId: req.params.projectId, userId: req.user._id });
    res.status(200).json({ project });
});

export const updateProject = handle(async (req, res) => {
    const { name, description } = req.body;
    const project = await projects.updateProject({ projectId: req.params.projectId, userId: req.user._id, name, description });
    await announce(project._id, name !== undefined ? `${label(req.user)} updated the room details` : null);
    res.status(200).json({ project });
});

export const deleteProject = handle(async (req, res) => {
    const { projectId } = req.params;
    await projects.deleteProject({ projectId, userId: req.user._id });
    emitToRoom(projectId, 'room-deleted', { projectId });
    await kickFromRoom(projectId);
    res.status(200).json({ message: 'Room deleted' });
});

export const addMembers = handle(async (req, res) => {
    const { projectId } = req.params;
    const { users, role = 'member' } = req.body;
    const { project, added } = await projects.addMembers({ projectId, userId: req.user._id, users, role });
    if (added.length) {
        const names = added.map(label);
        const who = names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ');
        const roleName = role === 'viewer' ? 'viewer' : role === 'admin' ? 'admin' : 'member';
        const asRole = added.length === 1 ? `${roleName === 'admin' ? 'an' : 'a'} ${roleName}` : `${roleName}s`;
        await announce(projectId, `${label(req.user)} added ${who} as ${asRole}`);
    }
    res.status(200).json({ project, addedCount: added.length });
});

export const changeMemberRole = handle(async (req, res) => {
    const { projectId, memberId } = req.params;
    const { project, member, previous } = await projects.changeMemberRole({
        projectId, userId: req.user._id, memberId, role: req.body.role,
    });
    if (previous !== req.body.role) {
        await announce(projectId, `${label(req.user)} made ${label(member)} ${ROLE_WORD[req.body.role]}`);
    }
    res.status(200).json({ project });
});

export const removeMember = handle(async (req, res) => {
    const { projectId, memberId } = req.params;
    const { project, member, leaving } = await projects.removeMember({ projectId, userId: req.user._id, memberId });
    await announce(projectId, leaving ? `${label(member)} left the room` : `${label(req.user)} removed ${label(member)}`);
    await kickFromRoom(projectId, memberId);
    res.status(200).json({ project, left: leaving });
});

export const transferOwnership = handle(async (req, res) => {
    const { projectId } = req.params;
    const { project, member } = await projects.transferOwnership({ projectId, userId: req.user._id, memberId: req.body.memberId });
    await announce(projectId, `${label(req.user)} transferred ownership to ${label(member)}`);
    res.status(200).json({ project });
});

export const setInvite = handle(async (req, res) => {
    const { enabled, role, regenerate } = req.body;
    const project = await projects.setInvite({ projectId: req.params.projectId, userId: req.user._id, enabled, role, regenerate });
    emitToRoom(project._id, 'room-updated', { projectId: project._id });
    res.status(200).json({ project });
});

export const previewInvite = handle(async (req, res) => {
    res.status(200).json(await projects.previewInvite({ code: req.params.code, userId: req.user._id }));
});

export const joinWithInvite = handle(async (req, res) => {
    const result = await projects.joinWithInvite({ code: req.params.code, userId: req.user._id });
    if (result.joined) {
        await announce(result.projectId, `${label(req.user)} joined with an invite link`);
    }
    res.status(200).json(result);
});

// ---- legacy endpoints kept for older clients
export const addUserToProject = handle(async (req, res) => {
    const { project, added } = await projects.addMembers({
        projectId: req.body.projectId, userId: req.user._id, users: req.body.users, role: 'member',
    });
    if (added.length) await announce(req.body.projectId, `${label(req.user)} added ${added.map(label).join(', ')}`);
    res.status(200).json({ project });
});

export const removeUserFromProjectController = handle(async (req, res) => {
    const { project, member, leaving } = await projects.removeMember({
        projectId: req.body.projectId, userId: req.user._id, memberId: req.body.userId,
    });
    await announce(req.body.projectId, leaving ? `${label(member)} left the room` : `${label(req.user)} removed ${label(member)}`);
    await kickFromRoom(req.body.projectId, req.body.userId);
    res.status(200).json({ project });
});
