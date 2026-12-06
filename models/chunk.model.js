import mongoose from 'mongoose';

// One retrievable piece of a ProjectDocument.
const chunkSchema = new mongoose.Schema({
    documentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ProjectDocument',
        required: true,
        index: true,
    },
    projectId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'project',
        required: true,
        index: true,
    },
    index: { type: Number, required: true },
    page: { type: Number, default: null },
    text: { type: String, required: true },
    // Embedding vector; empty when no embedding provider is configured.
    embedding: { type: [Number], default: undefined, select: false },
});

const DocumentChunk = mongoose.model('DocumentChunk', chunkSchema);

export default DocumentChunk;
