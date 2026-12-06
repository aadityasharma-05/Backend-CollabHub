import crypto from 'crypto';
import mongoose from 'mongoose';
import Project, { MEMBER_ROLES } from '../models/project.model.js';
import User from '../models/user.models.js';
import ChatRoom from '../models/chatRoom.model.js';
import Task from '../models/task.model.js';
import ProjectDocument from '../models/document.model.js';
import DocumentChunk from '../models/chunk.model.js';
import { httpError, roleOf, ROLE_RANK, permissionsFor, assertCan } from './permissions.js';

const USER_FIELDS = 'email name';
const idOf = (v) => String(v?._id ?? v ?? '');
const label = (u) => u?.name || u?.email || 'someone';

function assertId(id, name) {
    if (!id || !mongoose.Types.ObjectId.isValid(id)) throw httpError(400, `Invalid ${name}`);
}

async function populated(projectId) {
    return Project.findById(projectId)
        .populate('users', USER_FIELDS)
        .populate('createdBy', USER_FIELDS)
        .populate('members.user', USER_FIELDS)
        .populate('members.addedBy', USER_FIELDS);
}

/**
 * The shape the frontend uses for a room: members with roles, my role and my permissions.
 * The invite code is only shown to people who can manage invites.
 */
export function serializeProject(project, viewerId) {
    const p = project.toObject ? project.toObject() : project;
    const myRole = roleOf(p, viewerId);
    const entries = new Map((p.members || []).map((m) => [idOf(m.user), m]));
    const ownerId = idOf(p.createdBy);
    const members = (p.users || []).filter((u) => u && u.email).map((u) => {
        const uid = idOf(u);
        const entry = entries.get(uid);
        return {
            _id: uid,
            email: u.email,
            name: u.name || '',
            role: uid === ownerId ? 'owner' : entry?.role || 'member',
            joinedAt: entry?.joinedAt || (uid === ownerId ? p.createdAt : null),
            addedBy: entry?.addedBy ? { _id: idOf(entry.addedBy), email: entry.addedBy.email } : null,
        };
    }).sort((a, b) => ROLE_RANK[b.role] - ROLE_RANK[a.role] || a.email.localeCompare(b.email));

    const canInvite = permissionsFor(myRole)['invite:manage'];
    return {
        _id: idOf(p._id),
        name: p.name,
        description: p.description,
        createdBy: p.createdBy?.email ? { _id: ownerId, email: p.createdBy.email, name: p.createdBy.name || '' } : { _id: ownerId },
        users: members.map(({ _id, email, name }) => ({ _id, email, name })), // backward compatible
        members,
        myRole,
        permissions: permissionsFor(myRole),
        invite: canInvite
            ? { code: p.invite?.enabled ? p.invite.code : null, role: p.invite?.role || 'member', enabled: Boolean(p.invite?.enabled) }
            : undefined,
        lastActivityAt: p.lastActivityAt || p.updatedAt,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
    };
}

async function loadForUser(projectId, userId) {
    assertId(projectId, 'projectId');
    const project = await Project.findOne({ _id: projectId, users: userId });
    if (!project) throw httpError(404, 'Project not found');
    return { project, role: roleOf(project, userId) };
}

export const createProject = async ({ name, description, userId }) => {
    if (!name?.trim()) throw httpError(400, 'Project name is required');
    if (!userId) throw httpError(400, 'User ID is required to create a project');

    const project = await Project.create({
        name: name.trim(),
        description: description?.trim?.() || '',
        createdBy: userId,
        users: [userId],
        members: [],
    });
    return serializeProject(await populated(project._id), userId);
};

export const getAllProjectByUserId = async ({ userId, search = '' }) => {
    if (!userId) throw httpError(400, 'UserId is required');

    const query = { users: userId };
    const trimmed = search.trim();
    if (trimmed) {
        const rx = { $regex: trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        query.$or = [{ name: rx }, { description: rx }];
    }

    const projects = await Project.find(query)
        .populate('users', USER_FIELDS)
        .populate('createdBy', USER_FIELDS)
        .sort({ lastActivityAt: -1, updatedAt: -1 });

    // Last message preview for each room (one small query per room, using $slice).
    const rooms = await ChatRoom.find(
        { projectId: { $in: projects.map((p) => p._id) } },
        { projectId: 1, messages: { $slice: -1 } },
    ).populate('messages.sender', USER_FIELDS).lean();
    const lastByProject = new Map(rooms.map((r) => [idOf(r.projectId), r.messages?.[0]]));
    const taskCounts = await Task.aggregate([
        { $match: { projectId: { $in: projects.map((p) => p._id) }, status: { $ne: 'done' } } },
        { $group: { _id: '$projectId', open: { $sum: 1 } } },
    ]);
    const openTasks = new Map(taskCounts.map((t) => [idOf(t._id), t.open]));

    return projects.map((p) => {
        const s = serializeProject(p, userId);
        const last = lastByProject.get(s._id);
        return {
            ...s,
            openTasks: openTasks.get(s._id) || 0,
            lastMessage: last ? {
                text: last.deleted ? 'Message deleted' : last.message.slice(0, 120),
                who: last.type === 'system' ? null : last.type === 'ai' || last.isAI ? 'AI' : label(last.sender),
                at: last.timestamp,
            } : null,
        };
    });
};

export const getProjectById = async ({ projectId, userId }) => {
    await loadForUser(projectId, userId);
    return serializeProject(await populated(projectId), userId);
};

export const updateProject = async ({ projectId, userId, name, description }) => {
    const { role } = await loadForUser(projectId, userId);
    assertCan(role, 'room:edit', 'Only admins can edit room details');
    const set = {};
    if (typeof name === 'string') {
        if (!name.trim()) throw httpError(400, 'Room name cannot be empty');
        set.name = name.trim();
    }
    if (typeof description === 'string') set.description = description.trim();
    await Project.updateOne({ _id: projectId }, { $set: set });
    return serializeProject(await populated(projectId), userId);
};

export const addMembers = async ({ projectId, userId, users, role = 'member' }) => {
    const { project, role: myRole } = await loadForUser(projectId, userId);
    assertCan(myRole, 'members:manage', 'Only admins can add people');
    if (!MEMBER_ROLES.includes(role)) throw httpError(400, 'Invalid role');
    if (role === 'admin' && myRole !== 'owner') throw httpError(403, 'Only the owner can add admins');
    if (!Array.isArray(users) || !users.length) throw httpError(400, 'Choose at least one person');
    users.forEach((u) => assertId(u, 'userId'));

    const existing = new Set(project.users.map(idOf));
    const found = await User.find({ _id: { $in: users } }).select(USER_FIELDS).lean();
    const fresh = found.filter((u) => !existing.has(idOf(u)));
    if (fresh.length) {
        await Project.updateOne({ _id: projectId }, {
            $addToSet: { users: { $each: fresh.map((u) => u._id) } },
            $push: { members: { $each: fresh.map((u) => ({ user: u._id, role, addedBy: userId, joinedAt: new Date() })) } },
            $set: { lastActivityAt: new Date() },
        });
    }
    return { project: serializeProject(await populated(projectId), userId), added: fresh };
};

export const changeMemberRole = async ({ projectId, userId, memberId, role }) => {
    assertId(memberId, 'memberId');
    const { project, role: myRole } = await loadForUser(projectId, userId);
    assertCan(myRole, 'members:manage', 'Only admins can change roles');
    if (!MEMBER_ROLES.includes(role)) throw httpError(400, 'Invalid role');
    const current = roleOf(project, memberId);
    if (!current) throw httpError(404, 'This person is not in the room');
    if (current === 'owner') throw httpError(400, 'Use "transfer ownership" to change the owner');
    if (idOf(memberId) === idOf(userId)) throw httpError(400, 'You cannot change your own role');
    // Admins manage members and viewers; only the owner promotes to or demotes from admin.
    if ((current === 'admin' || role === 'admin') && myRole !== 'owner') {
        throw httpError(403, 'Only the owner can promote or demote admins');
    }

    const hasEntry = project.members.some((m) => idOf(m.user) === idOf(memberId));
    if (hasEntry) {
        await Project.updateOne({ _id: projectId, 'members.user': memberId }, { $set: { 'members.$.role': role } });
    } else {
        await Project.updateOne({ _id: projectId }, { $push: { members: { user: memberId, role, addedBy: userId } } });
    }
    const member = await User.findById(memberId).select(USER_FIELDS).lean();
    return { project: serializeProject(await populated(projectId), userId), member, previous: current };
};

export const removeMember = async ({ projectId, userId, memberId }) => {
    assertId(memberId, 'memberId');
    const { project, role: myRole } = await loadForUser(projectId, userId);
    const leaving = idOf(memberId) === idOf(userId);
    const target = roleOf(project, memberId);
    if (!target) throw httpError(404, 'This person is not in the room');
    if (target === 'owner') {
        throw httpError(400, leaving ? 'Transfer ownership to someone else before leaving' : 'The owner cannot be removed');
    }
    if (!leaving) {
        assertCan(myRole, 'members:manage', 'Only admins can remove people');
        if (target === 'admin' && myRole !== 'owner') throw httpError(403, 'Only the owner can remove an admin');
    }
    await Project.updateOne({ _id: projectId }, { $pull: { users: memberId, members: { user: memberId } } });
    await Task.updateMany({ projectId, assignee: memberId }, { $set: { assignee: null } });
    const member = await User.findById(memberId).select(USER_FIELDS).lean();
    return { project: leaving ? null : serializeProject(await populated(projectId), userId), member, leaving };
};

export const transferOwnership = async ({ projectId, userId, memberId }) => {
    assertId(memberId, 'memberId');
    const { project, role: myRole } = await loadForUser(projectId, userId);
    assertCan(myRole, 'room:transfer', 'Only the owner can transfer ownership');
    if (idOf(memberId) === idOf(userId)) throw httpError(400, 'You already own this room');
    if (!roleOf(project, memberId)) throw httpError(404, 'This person is not in the room');

    // New owner leaves the members list; the old owner stays as an admin.
    project.members = project.members.filter((m) => idOf(m.user) !== idOf(memberId));
    project.members.push({ user: userId, role: 'admin', addedBy: memberId });
    project.createdBy = memberId;
    await project.save();
    const member = await User.findById(memberId).select(USER_FIELDS).lean();
    return { project: serializeProject(await populated(projectId), userId), member };
};

export const deleteProject = async ({ projectId, userId }) => {
    const { role } = await loadForUser(projectId, userId);
    assertCan(role, 'room:delete', 'Only the owner can delete the room');
    await Promise.all([
        ChatRoom.deleteOne({ projectId }),
        Task.deleteMany({ projectId }),
        DocumentChunk.deleteMany({ projectId }),
        ProjectDocument.deleteMany({ projectId }),
    ]);
    await Project.deleteOne({ _id: projectId });
};

// ---------------------------------------------------------------- invite links

const newCode = () => crypto.randomBytes(9).toString('base64url'); // 12 url-safe chars

export const setInvite = async ({ projectId, userId, enabled, role, regenerate }) => {
    const { project, role: myRole } = await loadForUser(projectId, userId);
    assertCan(myRole, 'invite:manage', 'Only admins can manage invite links');
    const invite = project.invite || {};
    if (role !== undefined) {
        if (!['member', 'viewer'].includes(role)) throw httpError(400, 'Invite links can add members or viewers');
        invite.role = role;
    }
    if (enabled !== undefined) invite.enabled = Boolean(enabled);
    if (invite.enabled && (!invite.code || regenerate)) {
        invite.code = newCode();
        invite.createdBy = userId;
        invite.createdAt = new Date();
    }
    project.invite = invite;
    await project.save();
    return serializeProject(await populated(projectId), userId);
};

async function findByCode(code) {
    if (!code || typeof code !== 'string' || code.length > 40) throw httpError(404, 'This invite link is not valid');
    const project = await Project.findOne({ 'invite.code': code, 'invite.enabled': true })
        .populate('createdBy', USER_FIELDS);
    if (!project) throw httpError(404, 'This invite link is not valid or has been turned off');
    return project;
}

export const previewInvite = async ({ code, userId }) => {
    const project = await findByCode(code);
    return {
        projectId: idOf(project._id),
        name: project.name,
        description: project.description,
        memberCount: project.users.length,
        owner: project.createdBy?.email,
        role: project.invite.role,
        alreadyMember: project.users.some((u) => idOf(u) === idOf(userId)),
    };
};

export const joinWithInvite = async ({ code, userId }) => {
    const project = await findByCode(code);
    if (project.users.some((u) => idOf(u) === idOf(userId))) {
        return { projectId: idOf(project._id), joined: false };
    }
    await Project.updateOne({ _id: project._id }, {
        $addToSet: { users: userId },
        $push: { members: { user: userId, role: project.invite.role, addedBy: project.invite.createdBy, joinedAt: new Date() } },
        $set: { lastActivityAt: new Date() },
    });
    return { projectId: idOf(project._id), joined: true, role: project.invite.role };
};
