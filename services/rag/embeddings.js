// Embeddings through any OpenAI-compatible /embeddings endpoint.
// Gemini keys get Gemini embeddings automatically. Otherwise configure EMBEDDING_API_KEY
// (or a non-Groq OPENAI_API_KEY), and optionally EMBEDDING_BASE_URL, EMBEDDING_MODEL and
// EMBEDDING_DIMENSIONS. Without a key, retrieval uses keyword search only.
import { detectProvider } from '../ai.service.js';

const BATCH = 64;
const MAX_CHARS = 8000;
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';

export function embeddingConfig() {
    if ((process.env.EMBEDDING_PROVIDER || '').toLowerCase() === 'none') return null;

    const chatKey = process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY;
    const gemini = !process.env.EMBEDDING_API_KEY && chatKey && detectProvider(chatKey) === 'gemini';
    if (gemini) {
        return {
            apiKey: chatKey,
            baseUrl: (process.env.EMBEDDING_BASE_URL || GEMINI_BASE).replace(/\/+$/, ''),
            model: process.env.EMBEDDING_MODEL || 'gemini-embedding-001',
            dimensions: Number(process.env.EMBEDDING_DIMENSIONS) || 768,
        };
    }

    const openaiKey = process.env.OPENAI_API_KEY;
    const apiKey = process.env.EMBEDDING_API_KEY
        || (openaiKey && !openaiKey.startsWith('gsk_') ? openaiKey : null); // Groq has no embeddings API
    if (!apiKey) return null;

    return {
        apiKey,
        baseUrl: (process.env.EMBEDDING_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
        model: process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
        dimensions: Number(process.env.EMBEDDING_DIMENSIONS) || undefined,
    };
}

/**
 * Cosine thresholds for "this passage is relevant". Each embedding model has its own
 * scale: Gemini scores unrelated text around 0.4-0.5, OpenAI's small model far lower.
 */
export function relevanceGates(model) {
    if (/gemini/i.test(model || '')) return { withTerms: 0.55, alone: 0.6 };
    return { withTerms: 0.3, alone: 0.4 };
}

/** Returns an array of vectors, or null when embeddings are not configured. */
export async function embedTexts(texts) {
    const cfg = embeddingConfig();
    if (!cfg || texts.length === 0) return null;

    const vectors = [];
    for (let i = 0; i < texts.length; i += BATCH) {
        const input = texts.slice(i, i + BATCH).map((t) => t.slice(0, MAX_CHARS));
        const res = await fetch(`${cfg.baseUrl}/embeddings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
            body: JSON.stringify({ model: cfg.model, input, ...(cfg.dimensions ? { dimensions: cfg.dimensions } : {}) }),
            signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error?.message || `Embedding API error: ${res.status}`);
        }
        const data = await res.json();
        const batch = [...data.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
        vectors.push(...batch);
    }
    return vectors;
}

export async function embedQuery(text) {
    const v = await embedTexts([text]);
    return v ? v[0] : null;
}
