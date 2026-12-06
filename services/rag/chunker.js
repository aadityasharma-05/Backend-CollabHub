const DEFAULT_SIZE = 900;     // characters per chunk (~200 tokens)
const DEFAULT_OVERLAP = 150;  // characters carried into the next chunk

const splitSentences = (text) => text.match(/[^.!?\n]+[.!?]*\s*|\n/g) || [text];

/**
 * Splits [{ page, text }] into overlapping chunks that respect paragraph and
 * sentence boundaries. Returns [{ index, page, text }].
 */
export function chunkPages(pages, { size = DEFAULT_SIZE, overlap = DEFAULT_OVERLAP } = {}) {
    const chunks = [];

    for (const { page, text } of pages) {
        // Break into units no longer than `size`: paragraphs, or sentences of long paragraphs.
        const units = [];
        for (const para of text.split(/\n{2,}/)) {
            const p = para.trim();
            if (!p) continue;
            if (p.length <= size) {
                units.push(p);
                continue;
            }
            let buf = '';
            for (const s of splitSentences(p)) {
                if ((buf + s).length > size && buf) {
                    units.push(buf.trim());
                    buf = '';
                }
                if (s.length > size) {
                    for (let i = 0; i < s.length; i += size) units.push(s.slice(i, i + size).trim());
                } else {
                    buf += s;
                }
            }
            if (buf.trim()) units.push(buf.trim());
        }

        let current = '';
        for (const unit of units) {
            if (current && (current.length + unit.length + 2) > size) {
                chunks.push({ page, text: current });
                // Carry the tail of the previous chunk forward, starting at a word boundary.
                const tail = current.slice(-overlap);
                const cut = tail.indexOf(' ');
                current = (cut >= 0 ? tail.slice(cut + 1) : tail) + '\n\n' + unit;
            } else {
                current = current ? `${current}\n\n${unit}` : unit;
            }
        }
        if (current.trim()) chunks.push({ page, text: current });
    }

    return chunks.map((c, index) => ({ index, page: c.page, text: c.text.trim() }));
}
