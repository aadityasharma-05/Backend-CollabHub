import mongoose from 'mongoose';

// Roles inside a room. The owner is always `createdBy`; everyone else has an entry in `members`.
export const MEMBER_ROLES = ['admin', 'member', 'viewer'];

const memberSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: MEMBER_ROLES, default: 'member' },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    joinedAt: { type: Date, default: Date.now },
}, { _id: false });

const projectSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true,
        maxLength: 80,
    },
    description: {
        type: String,
        trim: true,
        default: '',
        maxLength: 500,
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },

    // Membership index: every member (owner included). Kept in sync with `members`
    // so membership checks stay a single indexed lookup.
    users: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        }
    ],

    // Role per member (owner excluded). Older rooms may have users without an entry: they count as "member".
    members: { type: [memberSchema], default: [] },

    invite: {
        code: { type: String, default: null },
        role: { type: String, enum: ['member', 'viewer'], default: 'member' },
        enabled: { type: Boolean, default: false },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        createdAt: { type: Date, default: null },
    },

    lastActivityAt: { type: Date, default: Date.now },

}, {
    timestamps: true,
})

projectSchema.index({ users: 1, name: 1 });
projectSchema.index({ createdBy: 1, createdAt: -1 });
projectSchema.index({ 'invite.code': 1 }, { unique: true, partialFilterExpression: { 'invite.code': { $type: 'string' } } });


const Project = mongoose.model('project', projectSchema)


export default Project;
