import http from 'http';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import app from './app.js';
import projectModel from './models/project.model.js';
import User from './models/user.models.js';
import connectionDb from './db/db.js';
import * as chatService from './services/chat.service.js';
import { isOriginAllowed } from './config/origins.js';
import { setIO } from './realtime.js';
import { answerQuestion } from './services/rag/rag.service.js';
import { can, roleOf } from './services/permissions.js';

dotenv.config();

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: (origin, callback) => callback(null, isOriginAllowed(origin)),
        credentials: true,
        methods: ['GET', 'POST']
    }
});

setIO(io);

// "@ai" as a word, so emails like name@aiden.com do not trigger the assistant.
const AI_MENTION = /(^|\s)@ai\b/i;

io.use(async (socket, next) => {
    try {
        const token = socket.handshake.auth?.token || socket.handshake.headers.authorization?.split(' ')[1];
        const projectId = socket.handshake.query.projectId;

        if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
            return next(new Error('Invalid projectId'));
        }
        if (!token) {
            return next(new Error('Authentication error'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (!decoded?.id) {
            return next(new Error('Authentication error'));
        }

        const project = await projectModel.exists({ _id: projectId, users: decoded.id });
        if (!project) {
            return next(new Error('Project not found'));
        }
        const user = await User.findById(decoded.id).select('email name').lean();
        if (!user) {
            return next(new Error('Authentication error'));
        }

        socket.user = { _id: String(user._id), email: user.email, name: user.name || '' };
        socket.data.userId = socket.user._id;
        socket.data.user = socket.user;
        socket.roomId = String(projectId);
        next();
    } catch (error) {
        console.error('Socket auth error:', error.message);
        next(new Error('Authentication error'));
    }
});

async function broadcastPresence(roomId) {
    const sockets = await io.in(roomId).fetchSockets();
    const online = new Map();
    for (const s of sockets) if (s.data?.user) online.set(s.data.user._id, s.data.user);
    io.to(roomId).emit('presence', { online: [...online.values()] });
}

async function currentRole(roomId, userId) {
    const project = await projectModel.findOne({ _id: roomId, users: userId }).select('createdBy users members').lean();
    return roleOf(project, userId);
}

io.on('connection', (socket) => {
    const roomId = socket.roomId;
    socket.join(roomId);
    broadcastPresence(roomId).catch(() => {});

    socket.on('project-message', async (data = {}) => {
        const clientId = typeof data.clientId === 'string' ? data.clientId.slice(0, 64) : null;
        try {
            const text = typeof data.message === 'string' ? data.message.trim() : '';
            if (!text || text.length > 8000) {
                return socket.emit('message-error', { clientId, error: 'Message must be 1-8000 characters' });
            }

            // Re-check the role on every message: it may have changed since the socket connected.
            const role = await currentRole(roomId, socket.user._id);
            if (!role) {
                socket.emit('removed-from-room', { projectId: roomId });
                return socket.disconnect(true);
            }
            if (!can(role, 'chat:send')) {
                return socket.emit('message-error', { clientId, error: 'Viewers can read the room but cannot post messages' });
            }

            const saved = await chatService.addMessageToRoom(roomId, socket.user._id, text, { replyTo: data.replyTo });
            io.to(roomId).emit('project-message', { ...saved, clientId });

            if (!AI_MENTION.test(text)) return;

            let question = text.replace(/(^|\s)@ai\b/gi, ' ').trim();
            if (saved.replyTo?.snippet) {
                question = `About this message from ${saved.replyTo.senderLabel}: "${saved.replyTo.snippet}"\n\n${question || 'Explain this message.'}`;
            }

            io.to(roomId).emit('ai-thinking', { active: true });
            try {
                // RAG pipeline: retrieve from the room's documents, route, then generate.
                const result = await answerQuestion({ projectId: roomId, question: question || text });
                const aiMessage = await chatService.addMessageToRoom(roomId, 'ai', result.answer, {
                    route: result.route,
                    sources: result.sources,
                    replyTo: saved._id,
                });
                io.to(roomId).emit('project-message', aiMessage);
            } catch (aiError) {
                console.error('AI generation failed:', aiError.message);
                const notConfigured = aiError.code === 'NO_AI_KEY';
                socket.emit('project-message', {
                    _id: `ai-error-${Date.now()}`,
                    type: 'ai',
                    isAI: true,
                    ephemeral: true,
                    sender: { _id: 'ai', email: 'AI', name: 'AI Assistant' },
                    message: notConfigured
                        ? 'The AI assistant is not configured on the server yet. Ask an admin to add an AI API key.'
                        : 'Sorry, I could not generate a response right now. Please try again in a moment.',
                    reactions: [],
                    timestamp: new Date().toISOString(),
                });
            } finally {
                io.to(roomId).emit('ai-thinking', { active: false });
            }
        } catch (error) {
            console.error('Message handler error:', error);
            socket.emit('message-error', { clientId, error: 'Message could not be sent' });
        }
    });

    socket.on('typing', (data = {}) => {
        socket.to(roomId).emit('typing', { user: socket.user, isTyping: Boolean(data.isTyping) });
    });

    socket.on('disconnect', () => {
        socket.to(roomId).emit('typing', { user: socket.user, isTyping: false });
        broadcastPresence(roomId).catch(() => {});
    });
});

const PORT = process.env.PORT || 5000;

// Listen first so the host (Render) sees an open port immediately,
// then connect to MongoDB with retries instead of exiting the process.
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});

connectionDb().catch((err) => {
    console.error('Database startup error:', err);
});

process.on('unhandledRejection', (reason) => {
    console.error('Unhandled promise rejection:', reason);
});
