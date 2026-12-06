// Embeddings through any OpenAI-compatible /embeddings endpoint.
// Configure with EMBEDDING_API_KEY (or a non-Groq OPENAI_API_KEY), and optionally
// EMBEDDING_BASE_URL and EMBEDDING_MODEL. Without a key, retrieval uses keyword search only.

const BATCH = 64;
const MAX_CHARS = 8000;

export function embeddingConfig() {
    if ((process.env.EMBEDDING_PROVIDER || '').toLowerCase() === 'none') return null;

    const openaiKey = process.env.OPENAI_API_KEY;
    const apiKey = process.env.EMBEDDING_API_KEY
        || (openaiKey && !openaiKey.startsWith('gsk_') ? openaiKey : null); // Groq has no embeddings API
    if (!apiKey) return null;

    return {
        apiKey,
        baseUrl: (process.env.EMBEDDING_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
        model: process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
    };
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
            body: JSON.stringify({ model: cfg.model, input }),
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
