// Chat completions through Gemini, Groq or OpenAI. All three speak the OpenAI wire
// format (Gemini through its OpenAI-compatible endpoint), so one client covers them.

const PROVIDERS = {
    gemini: {
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        model: 'gemini-3.5-flash',
        fallbackModel: 'gemini-3.5-flash-lite',
    },
    groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', fallbackModel: null },
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', fallbackModel: null },
};

/** Which provider a key belongs to, from AI_PROVIDER or the key's shape. */
export function detectProvider(apiKey) {
    const configured = process.env.AI_PROVIDER?.trim().toLowerCase();
    if (configured && PROVIDERS[configured]) return configured;
    if (process.env.GEMINI_API_KEY) return 'gemini';
    if (apiKey?.startsWith('gsk_')) return 'groq';
    if (apiKey?.startsWith('AIza') || apiKey?.startsWith('AQ.')) return 'gemini';
    return 'openai';
}

export function chatConfig() {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    const provider = detectProvider(apiKey);
    const defaults = PROVIDERS[provider];
    // AI_BASE_URL points at any OpenAI-compatible server (Ollama, LM Studio, OpenRouter, ...)
    const baseUrl = (process.env.AI_BASE_URL?.trim() || defaults.baseUrl).replace(/\/+$/, '');
    return {
        apiKey,
        provider,
        endpoint: `${baseUrl}/chat/completions`,
        model: process.env.AI_MODEL || process.env.OPENAI_MODEL || defaults.model,
        fallbackModel: process.env.AI_FALLBACK_MODEL || defaults.fallbackModel,
    };
}

// Reasoning models (gpt-oss, Gemini 3.x) spend tokens thinking before they answer:
// keep the thinking short and leave room so the answer itself is not cut off.
function requestBody(model, messages, maxTokens, temperature) {
    if (/gpt-oss|gemini/i.test(model)) {
        return { model, messages, max_tokens: maxTokens + 1024, temperature, reasoning_effort: 'low' };
    }
    return { model, messages, max_tokens: maxTokens, temperature };
}

async function callModel(cfg, model, messages, maxTokens, temperature) {
    let response;
    try {
        response = await fetch(cfg.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
            body: JSON.stringify(requestBody(model, messages, maxTokens, temperature)),
            signal: AbortSignal.timeout(30000),
        });
    } catch (err) {
        const e = new Error(err.name === 'TimeoutError' ? 'The AI model took too long to answer' : err.message);
        e.retryable = true;
        throw e;
    }

    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const body = Array.isArray(data) ? data[0] : data; // Gemini wraps errors in an array
        const e = new Error(body?.error?.message || `AI API error: ${response.status}`);
        e.status = response.status;
        e.retryable = response.status === 429 || response.status >= 500;
        throw e;
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
        const e = new Error('No content in AI response');
        e.retryable = true;
        throw e;
    }
    return content;
}

export async function chatCompletion(messages, { maxTokens = 400, temperature = 0.4 } = {}) {
    const cfg = chatConfig();
    if (!cfg) {
        const err = new Error('Missing AI API key in environment');
        err.code = 'NO_AI_KEY';
        throw err;
    }

    try {
        return await callModel(cfg, cfg.model, messages, maxTokens, temperature);
    } catch (err) {
        // Busy, rate-limited or slow: answer with the lighter fallback model instead of failing.
        if (!err.retryable || !cfg.fallbackModel || cfg.fallbackModel === cfg.model) throw err;
        console.warn(`AI model ${cfg.model} failed (${err.message}); retrying with ${cfg.fallbackModel}`);
        return callModel(cfg, cfg.fallbackModel, messages, maxTokens, temperature);
    }
}
