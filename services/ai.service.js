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

/** Which provider a key belongs to. A recognisable key shape wins over AI_PROVIDER,
 *  so a Groq key saved next to AI_PROVIDER=gemini (or the reverse) still works. */
function providerFromKey(apiKey) {
    if (apiKey?.startsWith('gsk_')) return 'groq';
    if (apiKey?.startsWith('AIza') || apiKey?.startsWith('AQ.')) return 'gemini';
    return null;
}

export function detectProvider(apiKey) {
    const fromKey = providerFromKey(apiKey);
    if (fromKey) return fromKey;
    const configured = process.env.AI_PROVIDER?.trim().toLowerCase();
    if (configured && PROVIDERS[configured]) return configured;
    if (process.env.GEMINI_API_KEY) return 'gemini';
    return 'openai';
}

// Ignore a configured model that obviously belongs to another provider.
function modelFits(provider, model) {
    if (!model) return false;
    if (provider === 'gemini') return /gemini|gemma/i.test(model);
    if (provider === 'groq') return !/gemini|^gpt-4|^gpt-5|^o\d/i.test(model);
    return !/gemini/i.test(model);
}

export function chatConfig() {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY)?.trim();
    if (!apiKey) return null;
    const provider = detectProvider(apiKey);
    const defaults = PROVIDERS[provider];
    const configuredModel = (process.env.AI_MODEL || process.env.OPENAI_MODEL)?.trim();
    const configuredFallback = process.env.AI_FALLBACK_MODEL?.trim();
    // AI_BASE_URL points at any OpenAI-compatible server (Ollama, LM Studio, OpenRouter, ...);
    // it is only honoured when the key is not a recognisable Groq/Gemini key.
    const customBase = !providerFromKey(apiKey) && process.env.AI_BASE_URL?.trim();
    const baseUrl = (customBase || defaults.baseUrl).replace(/\/+$/, '');
    return {
        apiKey,
        provider,
        endpoint: `${baseUrl}/chat/completions`,
        model: customBase || modelFits(provider, configuredModel) ? configuredModel || defaults.model : defaults.model,
        fallbackModel: modelFits(provider, configuredFallback) ? configuredFallback : defaults.fallbackModel,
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

async function callModel(cfg, model, messages, maxTokens, temperature, timeoutMs = 30000) {
    let response;
    try {
        response = await fetch(cfg.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
            body: JSON.stringify(requestBody(model, messages, maxTokens, temperature)),
            signal: AbortSignal.timeout(timeoutMs),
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
        // With a fallback available, don't keep people waiting on a slow main model.
        return await callModel(cfg, cfg.model, messages, maxTokens, temperature, cfg.fallbackModel ? 20000 : 45000);
    } catch (err) {
        // Busy, rate-limited or slow: answer with the lighter fallback model instead of failing.
        if (!err.retryable || !cfg.fallbackModel || cfg.fallbackModel === cfg.model) throw err;
        console.warn(`AI model ${cfg.model} failed (${err.message}); retrying with ${cfg.fallbackModel}`);
        return callModel(cfg, cfg.fallbackModel, messages, maxTokens, temperature);
    }
}
