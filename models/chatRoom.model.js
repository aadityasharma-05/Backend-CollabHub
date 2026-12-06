import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema({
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
    },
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
