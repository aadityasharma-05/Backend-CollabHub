// Chat completions through Groq or OpenAI (both use the OpenAI wire format).

export function chatConfig() {
    const apiKey = process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    const configured = process.env.AI_PROVIDER?.trim().toLowerCase();
    const isGroq = (configured || (apiKey.startsWith('gsk_') ? 'groq' : 'openai')) === 'groq';
    const baseUrl = process.env.AI_BASE_URL?.trim().replace(/\/+$/, '');
    return {
        apiKey,
        // AI_BASE_URL points at any OpenAI-compatible server (Ollama, LM Studio, OpenRouter, ...)
        endpoint: baseUrl ? `${baseUrl}/chat/completions`
            : isGroq ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions',
        model: process.env.AI_MODEL || process.env.OPENAI_MODEL || (isGroq ? 'openai/gpt-oss-120b' : 'gpt-4.1-mini'),
    };
}

// Reasoning models (gpt-oss) spend tokens thinking before they answer: keep the
// thinking short and leave room so the answer itself is not cut off.
function requestBody(model, messages, maxTokens, temperature) {
    if (/gpt-oss/i.test(model)) {
        return { model, messages, max_tokens: maxTokens + 1024, temperature, reasoning_effort: 'low' };
    }
    return { model, messages, max_tokens: maxTokens, temperature };
}

export async function chatCompletion(messages, { maxTokens = 400, temperature = 0.4 } = {}) {
    const cfg = chatConfig();
    if (!cfg) {
        const err = new Error('Missing AI API key in environment');
        err.code = 'NO_AI_KEY';
        throw err;
    }

    const response = await fetch(cfg.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify(requestBody(cfg.model, messages, maxTokens, temperature)),
        signal: AbortSignal.timeout(45000),
    });

    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error?.message || `AI API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error('No content in AI response');
    return content;
}
