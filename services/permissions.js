// Role-based access for project rooms.
//   owner  - everything, including deleting the room and transferring ownership
//   admin  - manage members, roles (below admin), invites, room details, any message or document
//   member - chat, react, upload documents, manage tasks
//   viewer - read-only: sees chat, documents and tasks, cannot post

export const ROLE_RANK = { viewer: 1, member: 2, admin: 3, owner: 4 };

const ACTIONS = {
    'chat:read': 'viewer',
    'chat:send': 'member',
    'chat:react': 'member',
    'chat:pin': 'admin',
    'chat:moderate': 'admin', // delete other people's messages
    'chat:clear': 'admin',
    'docs:read': 'viewer',
    'docs:upload': 'member',
    'docs:moderate': 'admin', // delete documents uploaded by others
    'tasks:read': 'viewer',
    'tasks:write': 'member',
    'ai:use': 'member',
    'members:manage': 'admin',
    'invite:manage': 'admin',
    'room:edit': 'admin',
    'room:delete': 'owner',
    'room:transfer': 'owner',
};

const idOf = (value) => String(value?._id ?? value ?? '');

export function roleOf(project, userId) {
    if (!project || !userId) return null;
    const uid = idOf(userId);
    if (idOf(project.createdBy) === uid) return 'owner';
    const entry = (project.members || []).find((m) => idOf(m.user) === uid);
    if (entry) return entry.role;
    return (project.users || []).some((u) => idOf(u) === uid) ? 'member' : null;
}

export function can(role, action) {
    const needed = ACTIONS[action];
    if (!needed) throw new Error(`Unknown permission: ${action}`);
    return Boolean(role) && ROLE_RANK[role] >= ROLE_RANK[needed];
}

export function permissionsFor(role) {
    return Object.fromEntries(Object.keys(ACTIONS).map((a) => [a, can(role, a)]));
}

export function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

export function assertCan(role, action, message = 'You do not have permission to do that') {
    if (!can(role, action)) throw httpError(403, message);
}
