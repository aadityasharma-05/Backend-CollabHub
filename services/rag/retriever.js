// Hybrid retrieval over one room's chunks:
//   BM25 keyword scores  +  cosine similarity of embeddings (when available),
// merged with Reciprocal Rank Fusion.

const STOPWORDS = new Set(('a an and are as at be but by can could did do does for from had has have how i if in into is it its '
    + 'me my of on or our so than that the their them then there these they this those to us was we were what when where '
    + 'which who why will with would you your about tell explain please give show ai summarize summarise describe list '
    // words that point at the documents rather than describe the question
    + 'according report reports document documents doc docs file files pdf uploaded mention mentioned say says said').split(' '));

export function tokenize(text) {
    return (text.toLowerCase().match(/[a-z0-9]+/g) || [])
        .filter((t) => t.length > 1 && !STOPWORDS.has(t))
        .map((t) => (t.length > 4 && t.endsWith('ies') ? t.slice(0, -3) + 'y'
            : t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t));
}

function bm25(chunks, queryTerms, k1 = 1.5, b = 0.75) {
    const docs = chunks.map((c) => tokenize(c.text));
    const avgLen = docs.reduce((n, d) => n + d.length, 0) / (docs.length || 1);
    const df = new Map();
    for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);

    const uniqueQ = [...new Set(queryTerms)];
    return docs.map((d) => {
        const tf = new Map();
        for (const t of d) tf.set(t, (tf.get(t) || 0) + 1);
        let score = 0;
        let matched = 0;
        for (const q of uniqueQ) {
            const f = tf.get(q);
            if (!f) continue;
            matched += 1;
            const n = df.get(q) || 0;
            const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
            score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / avgLen)));
        }
        return { score, coverage: uniqueQ.length ? matched / uniqueQ.length : 0 };
    });
}

function cosine(a, b) {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

// Default relevance gates (cosine values on the text-embedding-3-small scale);
// callers pass model-specific ones from relevanceGates().
const MIN_COVERAGE = 0.34;        // share of query keywords a chunk must contain, or
const MIN_COSINE_WITH_TERMS = 0.3; // semantic match when at least one keyword overlaps, or
const MIN_COSINE_ALONE = 0.4;      // a stronger semantic match with no keyword overlap

/**
 * chunks: [{ _id, text, embedding?, ... }]
 * Returns { hits: [...chunk, score, cosine, coverage], relevant: boolean }
 */
export function rankChunks(chunks, query, queryVector, { topK = 4, gates } = {}) {
    const minWithTerms = gates?.withTerms ?? MIN_COSINE_WITH_TERMS;
    const minAlone = gates?.alone ?? MIN_COSINE_ALONE;
    if (!chunks.length) return { hits: [], relevant: false };

    const terms = tokenize(query);
    const lex = bm25(chunks, terms);
    const sem = queryVector
        ? chunks.map((c) => (c.embedding?.length === queryVector.length ? cosine(c.embedding, queryVector) : null))
        : chunks.map(() => null);

    const rrf = new Array(chunks.length).fill(0);
    const addRanks = (scores) => {
        scores.map((s, i) => [s, i]).filter(([s]) => s !== null && s > 0)
            .sort((x, y) => y[0] - x[0])
            .forEach(([, i], rank) => { rrf[i] += 1 / (60 + rank + 1); });
    };
    addRanks(lex.map((l) => l.score));
    addRanks(sem);

    const scored = chunks.map((c, i) => ({
        ...c,
        score: rrf[i],
        bm25: lex[i].score,
        coverage: lex[i].coverage,
        cosine: sem[i],
        passes: lex[i].coverage >= MIN_COVERAGE
            || (sem[i] !== null && sem[i] >= (lex[i].coverage > 0 ? minWithTerms : minAlone)),
    }));

    const hits = scored.filter((c) => c.score > 0 && c.passes)
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);

    return { hits, relevant: hits.length > 0 };
}
