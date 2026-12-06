import { validationResult } from 'express-validator';
import * as rag from '../services/rag/rag.service.js';
import { emitToRoom } from '../realtime.js';
import { can } from '../services/permissions.js';
import { addSystemMessage } from '../services/chat.service.js';

const fail = (res, err, fallback) => {
    if (!err.status) console.error(fallback, err);
    return res.status(err.status || 500).json({ error: err.message || fallback });
};

export const uploadDocument = async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Attach a file in the "file" field' });
    }
    try {
        const doc = await rag.ingestDocument({ projectId: req.params.projectId, userId: req.user._id, file: req.file });
        const payload = { ...doc.toObject(), uploadedBy: { _id: req.user._id, email: req.user.email, name: req.user.name || '' } };
        emitToRoom(req.params.projectId, 'documents-updated', { action: 'added', document: payload });
        addSystemMessage(req.params.projectId, `${req.user.name || req.user.email} shared ${doc.filename}`)
            .then((m) => emitToRoom(req.params.projectId, 'project-message', m)).catch(() => {});
        return res.status(201).json({ document: payload });
    } catch (err) {
        return fail(res, err, 'Could not process this document');
    }
};

export const listDocuments = async (req, res) => {
    try {
        const documents = await rag.listDocuments(req.params.projectId);
        return res.status(200).json({ documents });
    } catch (err) {
        return fail(res, err, 'Could not load documents');
    }
};

export const deleteDocument = async (req, res) => {
    try {
        const doc = await rag.deleteDocument(req.params.projectId, req.params.documentId, {
            userId: req.user._id,
            canModerate: can(req.role, 'docs:moderate'),
        });
        emitToRoom(req.params.projectId, 'documents-updated', { action: 'removed', documentId: doc._id });
        return res.status(200).json({ message: 'Document deleted', documentId: doc._id });
    } catch (err) {
        return fail(res, err, 'Could not delete document');
    }
};

// Ask the room's documents a question over REST (not posted to the chat).
export const askDocuments = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    try {
        const result = await rag.answerQuestion({ projectId: req.params.projectId, question: req.body.question });
        return res.status(200).json(result);
    } catch (err) {
        return fail(res, err, 'Could not answer this question');
    }
};

// Debug view of what retrieval finds, without calling the language model.
export const searchDocuments = async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'Query parameter "q" is required' });
    try {
        const { hits, relevant, documentCount, usedEmbeddings } = await rag.retrieve(req.params.projectId, q, { topK: 5 });
        return res.status(200).json({
            relevant,
            documentCount,
            usedEmbeddings,
            route: rag.routeQuery(q, { relevant }),
            results: hits.map((h) => ({
                filename: h.filename, page: h.page, chunkIndex: h.index,
                score: Number(h.score.toFixed(4)), coverage: Number(h.coverage.toFixed(2)),
                cosine: h.cosine === null ? null : Number(h.cosine.toFixed(3)),
                text: h.text,
            })),
        });
    } catch (err) {
        return fail(res, err, 'Search failed');
    }
};
