import http from 'http';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import app from './app.js';
import projectModel from './models/project.model.js';
import connectionDb from './db/db.js';
import * as chatService from './services/chat.service.js';
import { isOriginAllowed } from './config/origins.js';
import { setIO } from './realtime.js';
import { answerQuestion } from './services/rag/rag.service.js';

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

        socket.project = await projectModel.findOne({ _id: projectId, users: decoded.id });
        if (!socket.project) {
            return next(new Error('Project not found'));
        }

        socket.user = {
            _id: decoded.id,
            email: decoded.email
        };

        next();
    } catch (error) {
        console.error('Socket auth error:', error.message);
        next(new Error('Authentication error'));
    }
});

io.on('connection', (socket) => {
    if (!socket.project || !socket.project._id) {
        console.error('Invalid socket connection: missing project');
        socket.disconnect();
        return;
    }

    socket.roomId = socket.project._id.toString();
    console.log('User connected to room:', socket.roomId);
    socket.join(socket.roomId);

    socket.on('project-message', async (data) => {
        try {
            const message = data.message;
            if (!message || typeof message !== 'string') {
                return;
            }

            // Save message to database
            await chatService.addMessageToRoom(socket.roomId, socket.user._id, message);

            const aiIsPresentInMessage = message.includes('@ai');
            socket.broadcast.to(socket.roomId).emit('project-message', data);

            if (aiIsPresentInMessage) {
                const prompt = message.replace('@ai', '').trim();

                try {
                    // RAG pipeline: retrieve from the room's documents, route, then generate.
                    const result = await answerQuestion({ projectId: socket.roomId, question: prompt || message });
                    const aiMessage = {
                        message: result.answer,
                        sender: {
                            _id: 'ai',
                            email: 'AI'
                        },
                        route: result.route,
                        sources: result.sources,
                        timestamp: new Date().toISOString()
                    };

                    // Emit first so a DB hiccup never hides the AI reply
                    io.to(socket.roomId).emit('project-message', aiMessage);

                    await chatService.addMessageToRoom(socket.roomId, 'ai', result.answer, {
                        route: result.route,
                        sources: result.sources,
                    });
                } catch (aiError) {
                    console.error('AI generation failed:', aiError.message);
                    const errorMessage = {
                        message: 'Sorry, I could not generate a response at this moment.',
                        sender: {
                            _id: 'ai',
                            email: 'AI'
                        },
                        timestamp: new Date().toISOString()
                    };
                    
                    io.to(socket.roomId).emit('project-message', errorMessage);
                }
            }
        } catch (error) {
            console.error('Message handler error:', error);
            socket.emit('message-error', { error: 'Message could not be processed' });
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected from room:', socket.roomId);
        socket.leave(socket.roomId);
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
