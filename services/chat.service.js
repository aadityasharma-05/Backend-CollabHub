import ChatRoom from '../models/chatRoom.model.js';

export const getOrCreateChatRoom = async (projectId) => {
    let chatRoom = await ChatRoom.findOne({ projectId });
    
    if (!chatRoom) {
        chatRoom = await ChatRoom.create({
            projectId,
            messages: [],
        });
    }
    
    return chatRoom;
};

export const addMessageToRoom = async (projectId, senderId, message, meta = {}) => {
    const chatRoom = await getOrCreateChatRoom(projectId);
    
    const isAI = senderId === 'ai';
    chatRoom.messages.push({
        sender: isAI ? null : senderId,
        isAI,
        message,
        ...(isAI && meta.route ? { route: meta.route } : {}),
        ...(isAI && meta.sources?.length ? { sources: meta.sources } : {}),
        timestamp: new Date(),
    });
    
    await chatRoom.save();
    
    // Return the last message with populated sender
    await chatRoom.populate('messages.sender', 'email');
    
    const lastMessage = chatRoom.messages[chatRoom.messages.length - 1];
    return {
        _id: chatRoom._id,
        lastMessage,
        messageCount: chatRoom.messages.length,
    };
};

export const getChatRoomMessages = async (projectId, limit = 50, skip = 0) => {
    const chatRoom = await ChatRoom.findOne({ projectId })
        .populate('messages.sender', 'email _id')
        .lean();
    
    if (!chatRoom) {
        return {
            projectId,
            messages: [],
            total: 0,
        };
    }
    
    // Get messages in reverse order (newest first), then reverse back for display
    const messages = chatRoom.messages
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
        .slice(skip, skip + limit)
        .reverse()
        .map((msg) => (msg.isAI
            ? { ...msg, sender: { _id: 'ai', email: 'AI' } }
            : msg));
    
    return {
        projectId,
        messages,
        total: chatRoom.messages.length,
        hasMore: skip + limit < chatRoom.messages.length,
    };
};

export const clearChatRoom = async (projectId) => {
    return await ChatRoom.findOneAndUpdate(
        { projectId },
        { messages: [] },
        { new: true }
    );
};
