import mongoose from 'mongoose';
import ProjectDocument from '../../models/document.model.js';
import DocumentChunk from '../../models/chunk.model.js';
import ChatRoom from '../../models/chatRoom.model.js';
import { extractText } from './extract.js';
import { chunkPages } from './chunker.js';
import { embedTexts, embedQuery, embeddingConfig, relevanceGates } from './embeddings.js';
import { rankChunks } from './retriever.js';
import { chatCompletion } from '../ai.service.js';

const MAX_CHUNKS_PER_ROOM = 5000;
const HISTORY_MESSAGES = 12;

// ---------------------------------------------------------------- ingestion

export async function ingestDocument({ projectId, userId, file }) {
    const { pages, pageCount, characters } = await extractText(file.buffer, file.originalname);
    const chunks = chunkPages(pages);

    let vectors = null;
    let embeddingModel = null;
    try {
        vectors = await embedTexts(chunks.map((c) => c.text));
        embeddingModel = vectors ? embeddingConfig().model : null;
    } catch (err) {
        // Keep the document searchable by keywords even if the embedding API fails.
        console.error('Embedding failed, storing for keyword search only:', err.message);
        vectors = null;
    }

    const doc = await ProjectDocument.create({
        projectId,
        uploadedBy: userId,
        filename: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        pageCount,
        characters,
        chunkCount: chunks.length,
        searchMode: vectors ? 'embedded' : 'keyword',
        embeddingModel,
    });

    try {
        await DocumentChunk.insertMany(chunks.map((c, i) => ({
            documentId: doc._id,
            projectId,
            index: c.index,
            page: c.page,
            text: c.text,
            ...(vectors ? { embedding: vectors[i] } : {}),
        })));
    } catch (err) {
        await ProjectDocument.deleteOne({ _id: doc._id });
        throw err;
    }

    return doc;
}

export async function listDocuments(projectId) {
    return ProjectDocument.find({ projectId })
        .populate('uploadedBy', 'email name')
        .sort({ createdAt: -1 })
        .lean();
}

export async function deleteDocument(projectId, documentId, { userId, canModerate = true } = {}) {
    if (!mongoose.Types.ObjectId.isValid(documentId)) {
        const err = new Error('Invalid documentId');
        err.status = 400;
        throw err;
    }
    const existing = await ProjectDocument.findOne({ _id: documentId, projectId }).lean();
    if (!existing) {
        const err = new Error('Document not found');
        err.status = 404;
        throw err;
    }
    if (!canModerate && String(existing.uploadedBy) !== String(userId)) {
        const err = new Error('You can only delete documents you uploaded');
        err.status = 403;
        throw err;
    }
    const doc = await ProjectDocument.findOneAndDelete({ _id: documentId, projectId });
    if (!doc) {
        const err = new Error('Document not found');
        err.status = 404;
        throw err;
    }
    await DocumentChunk.deleteMany({ documentId: doc._id });
    return doc;
}

// ---------------------------------------------------------------- retrieval

export async function retrieve(projectId, question, { topK = 4 } = {}) {
    const docs = await ProjectDocument.find({ projectId }).select('filename searchMode').lean();
    if (!docs.length) return { hits: [], relevant: false, documentCount: 0 };

    const anyEmbedded = docs.some((d) => d.searchMode === 'embedded');
    let queryVector = null;
    if (anyEmbedded) {
        try {
            queryVector = await embedQuery(question);
        } catch (err) {
            console.error('Query embedding failed, using keyword search:', err.message);
        }
    }

    const query = DocumentChunk.find({ projectId }).limit(MAX_CHUNKS_PER_ROOM).lean();
    if (queryVector) query.select('+embedding');
    const chunks = await query;

    const names = new Map(docs.map((d) => [String(d._id), d.filename]));
    const { hits, relevant } = rankChunks(chunks, question, queryVector, { topK, gates: relevanceGates(embeddingConfig()?.model) });
    return {
        hits: hits.map((h) => ({ ...h, embedding: undefined, filename: names.get(String(h.documentId)) || 'document' })),
        relevant,
        documentCount: docs.length,
        usedEmbeddings: Boolean(queryVector),
    };
}

// ---------------------------------------------------------------- AI router

const DOC_INTENT = /\b(doc|docs|document|documents|file|files|pdf|report|upload(?:ed)?|attachment|according to|in the (?:notes|spec|paper))\b/i;
const CHAT_INTENT = /\b(summari[sz]e|recap|discussion|conversation|chat|so far|what did (?:we|they)|next steps|action items|status update)\b/i;

/**
 * Decides how to answer: 'documents' (RAG), 'conversation' (use room history) or 'general'.
 */
export function routeQuery(question, retrieval) {
    if (retrieval.relevant) {
        if (CHAT_INTENT.test(question) && !DOC_INTENT.test(question)) return 'conversation';
        return 'documents';
    }
    if (CHAT_INTENT.test(question)) return 'conversation';
    return 'general';
}

async function recentHistory(projectId) {
    const room = await ChatRoom.findOne({ projectId }).populate('messages.sender', 'email').lean();
    if (!room) return [];
    return room.messages
        .filter((m) => !m.deleted && m.type !== 'system')
        .slice(-HISTORY_MESSAGES)
        .map((m) => `${m.isAI ? 'AI' : m.sender?.email || 'member'}: ${m.message}`.slice(0, 600));
}

const SYSTEM = 'You are the AI assistant inside a team collaboration room. Be concise, clear and useful. '
    + 'Use plain text with short paragraphs or bullet points.';

function buildMessages(route, question, hits, history) {
    const messages = [{ role: 'system', content: SYSTEM }];
    if (history.length) {
        messages.push({ role: 'system', content: `Recent room conversation (oldest first):\n${history.join('\n')}` });
    }
    if (route === 'documents') {
        const context = hits.map((h, i) => `[${i + 1}] ${h.filename}${h.page ? `, page ${h.page}` : ''}\n${h.text}`).join('\n\n');
        messages.push({
            role: 'system',
            content: 'Answer the question using the document excerpts below. Cite the excerpts you use like [1] or [2]. '
                + 'If the excerpts do not contain the answer, say that the room\'s documents do not cover it, '
                + 'then give a brief general answer labelled "General knowledge:".\n\n'
                + `Document excerpts:\n${context}`,
        });
    } else if (route === 'conversation') {
        messages.push({ role: 'system', content: 'Base your answer on the recent room conversation above.' });
    }
    messages.push({ role: 'user', content: question });
    return messages;
}

const toSources = (hits) => hits.map((h, i) => ({
    ref: i + 1,
    documentId: h.documentId,
    filename: h.filename,
    page: h.page ?? null,
    chunkIndex: h.index,
    snippet: h.text.length > 280 ? `${h.text.slice(0, 280).trim()}…` : h.text,
}));

/**
 * Full RAG answer for a room. Returns { answer, route, sources, usedEmbeddings }.
 */
export async function answerQuestion({ projectId, question }) {
    const retrieval = await retrieve(projectId, question);
    const route = routeQuery(question, retrieval);
    const hits = route === 'documents' ? retrieval.hits : [];
    const history = await recentHistory(projectId);
    const sources = toSources(hits);

    try {
        const answer = await chatCompletion(buildMessages(route, question, hits, history), {
            maxTokens: route === 'documents' ? 600 : 350,
        });
        return { answer, route, sources, usedEmbeddings: retrieval.usedEmbeddings || false };
    } catch (err) {
        // Without a language model we can still return the retrieved passages.
        if (err.code === 'NO_AI_KEY' && sources.length) {
            const answer = 'The AI model is not configured, but these passages from the room\'s documents match your question:\n\n'
                + sources.map((s) => `[${s.ref}] ${s.filename}${s.page ? ` (p. ${s.page})` : ''}: ${s.snippet}`).join('\n\n');
            return { answer, route, sources, usedEmbeddings: retrieval.usedEmbeddings || false };
        }
        throw err;
    }
}
