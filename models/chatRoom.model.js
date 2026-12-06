import mongoose from 'mongoose';

const reactionSchema = new mongoose.Schema({
    emoji: { type: String, required: true },
    users: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
}, { _id: false });

const messageSchema = new mongoose.Schema({
    // user: written by a member · ai: assistant answer · system: room event (joined, role changed...)
    type: {
        type: String,
        enum: ['user', 'ai', 'system'],
        default: 'user',
    },
    sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
    },
    isAI: {
        type: Boolean,
        default: false,
    },
    // For AI answers: how the router answered and which document chunks were used.
    route: {
        type: String,
        default: undefined,
    },
    sources: {
        type: [{
            _id: false,
            ref: Number,
            documentId: mongoose.Schema.Types.ObjectId,
            filename: String,
            page: Number,
            chunkIndex: Number,
            snippet: String,
        }],
        default: undefined,
    },
    message: {
        type: String,
        required: true,
        trim: true,
        maxLength: 8000,
    },
    replyTo: {
        type: {
            _id: false,
            messageId: mongoose.Schema.Types.ObjectId,
            senderLabel: String,
            snippet: String,
        },
        default: undefined,
    },
    reactions: { type: [reactionSchema], default: undefined },
    pinned: { type: Boolean, default: false },
    pinnedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: undefined },
    editedAt: { type: Date, default: undefined },
    deleted: { type: Boolean, default: false },
    timestamp: {
        type: Date,
        default: Date.now,
    },
});

const chatRoomSchema = new mongoose.Schema({
    projectId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'project',
        required: true,
        unique: true,
    },
    messages: [messageSchema],
}, {
    timestamps: true,
});

// Index for efficient queries
chatRoomSchema.index({ 'messages.timestamp': -1 });

const ChatRoom = mongoose.model('ChatRoom', chatRoomSchema);

export default ChatRoom;
