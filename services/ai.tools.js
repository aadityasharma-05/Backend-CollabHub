// Room-level AI tools built on the same chat completion helper as @ai.
import { chatCompletion } from './ai.service.js';
import { recentTranscript } from './chat.service.js';
import { httpError } from './permissions.js';

const transcriptText = (items) => items.map((m) => `${m.who}: ${m.text}`).join('\n');

function noKey(err) {
    if (err.code === 'NO_AI_KEY') throw httpError(503, 'The AI assistant is not configured on the server yet');
    throw httpError(502, 'The AI assistant could not answer right now. Try again in a moment.');
}

/** "Catch me up": a short private summary of the recent discussion. */
export async function summarizeRoom(projectId, { count = 60 } = {}) {
    const items = await recentTranscript(projectId, count);
    if (items.length < 2) {
        return { summary: 'There is not much to summarize yet. Start the conversation and come back later.', messageCount: items.length };
    }
    try {
        const summary = await chatCompletion([
            {
                role: 'system',
                content: 'You summarize a team chat for someone who just joined. Reply in plain text with these headings: '
                    + '"Summary" (2-3 sentences), "Decisions" (bullets, or "None yet"), "Open questions" (bullets, or "None"), '
                    + '"Next steps" (bullets with owner names when known). Keep it under 180 words.',
            },
            { role: 'user', content: `Chat (oldest first):\n${transcriptText(items)}` },
        ], { maxTokens: 450, temperature: 0.3 });
        return { summary, messageCount: items.length };
    } catch (err) {
        return noKey(err);
    }
}

function parseTaskList(text) {
    const tryJson = (s) => {
        try {
            const v = JSON.parse(s);
            return Array.isArray(v) ? v : Array.isArray(v?.tasks) ? v.tasks : null;
        } catch {
            return null;
        }
    };
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
    const arrayLike = text.match(/\[[\s\S]*\]/)?.[0];
    let list = tryJson(text) || (fenced && tryJson(fenced)) || (arrayLike && tryJson(arrayLike));
    if (!list) {
        // Fallback: one task per bullet or numbered line.
        list = text.split('\n')
            .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
            .filter((l) => l.length > 3 && l.length < 200)
            .map((title) => ({ title }));
    }
    return list
        .map((t) => (typeof t === 'string' ? { title: t } : t))
        .filter((t) => t && typeof t.title === 'string' && t.title.trim())
        .slice(0, 10)
        .map((t) => ({
            title: t.title.trim().slice(0, 200),
            assigneeEmail: typeof t.assignee === 'string' ? t.assignee.trim().toLowerCase() : null,
            priority: ['low', 'medium', 'high'].includes(t.priority) ? t.priority : 'medium',
        }));
}

/** Reads the recent chat and suggests action items. The client decides which to keep. */
export async function extractTasks(projectId, members) {
    const items = await recentTranscript(projectId, 80);
    if (items.length < 2) return { suggestions: [] };
    const emails = members.map((m) => m.email);
    try {
        const raw = await chatCompletion([
            {
                role: 'system',
                content: 'Extract concrete action items from a team chat. Return ONLY a JSON array, no prose, like '
                    + '[{"title":"Set up the staging server","assignee":"rahul@example.com","priority":"high"}]. '
                    + `Use an assignee only if the chat makes the owner clear, and only from this list: ${emails.join(', ') || 'none'}. `
                    + 'priority is low, medium or high. Skip anything already marked done. At most 8 items. Return [] if there are none.',
            },
            { role: 'user', content: `Chat (oldest first):\n${transcriptText(items)}` },
        ], { maxTokens: 500, temperature: 0.2 });
        const byEmail = new Map(members.map((m) => [m.email.toLowerCase(), m._id]));
        const suggestions = parseTaskList(raw).map((t) => ({
            title: t.title,
            priority: t.priority,
            assignee: t.assigneeEmail ? byEmail.get(t.assigneeEmail) || null : null,
        }));
        return { suggestions };
    } catch (err) {
        return noKey(err);
    }
}

const TONES = {
    clearer: 'Rewrite it to be clearer and well structured. Keep the meaning and roughly the same length.',
    shorter: 'Make it shorter and more direct. Keep every important detail.',
    formal: 'Rewrite it in a polite, professional tone suitable for stakeholders.',
    friendly: 'Rewrite it in a warm, friendly tone.',
    fix: 'Only fix spelling, grammar and punctuation. Change nothing else.',
};

/** Improves a draft before it is sent. Never posts anything itself. */
export async function rewriteMessage(text, tone = 'clearer') {
    const instruction = TONES[tone];
    if (!instruction) throw httpError(400, 'Unknown tone');
    try {
        const out = await chatCompletion([
            { role: 'system', content: `You edit chat messages. ${instruction} Reply with the rewritten message only, no quotes or explanation.` },
            { role: 'user', content: text },
        ], { maxTokens: 400, temperature: 0.4 });
        return { text: out.replace(/^["“]|["”]$/g, '').trim() };
    } catch (err) {
        return noKey(err);
    }
}

export const REWRITE_TONES = Object.keys(TONES);
