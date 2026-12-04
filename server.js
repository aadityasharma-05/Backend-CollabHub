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

dotenv.config();

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: (origin, callback) => callback(null, isOriginAllowed(origin)),
        credentials: true,
        methods: ['GET', 'POST']
    }
});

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
                    const result = await generateResult(prompt);
                    const aiMessage = {
                        message: result,
                        sender: {
                            _id: 'ai',
                            email: 'AI'
                        },
                        timestamp: new Date().toISOString()
                    };
                    
                    // Emit first so a DB hiccup never hides the AI reply
                    io.to(socket.roomId).emit('project-message', aiMessage);

                    // Save AI message to database (sender is null, isAI flag set)
                    await chatService.addMessageToRoom(socket.roomId, 'ai', result);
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

async function generateResult(prompt) {
    const apiKey = process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY;
    if (!apiKey) {
        throw new Error('Missing AI API key in environment');
    }

    if (!prompt || prompt.trim().length === 0) {
        throw new Error('Empty prompt provided');
    }

    try {
        const configuredProvider = process.env.AI_PROVIDER?.trim().toLowerCase();
        const detectedProvider = configuredProvider || (apiKey.startsWith('gsk_') ? 'groq' : 'openai');
        const isGroq = detectedProvider === 'groq';
        const endpoint = isGroq
            ? 'https://api.groq.com/openai/v1/chat/completions'
            : 'https://api.openai.com/v1/chat/completions';
        const model = process.env.AI_MODEL
            || process.env.OPENAI_MODEL
            || (isGroq ? 'llama-3.3-70b-versatile' : 'gpt-4.1-mini');

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                messages: [
                    {
                        role: 'system',
                        content: 'You are a helpful AI assistant for a team collaboration workspace. Keep answers concise and useful.'
                    },
                    {
                        role: 'user',
                        content: prompt
                    }
                ],
                max_tokens: 250,
                temperature: 0.7,
            }),
        });

        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error?.message || `AI API error: ${response.status}`);
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content?.trim() || data.output_text?.trim();
        if (!content) {
            throw new Error('No content in AI response');
        }

        return content;
    } catch (error) {
        console.error('AI fetch error:', error);
        throw error;
    }
}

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
