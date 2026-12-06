import mongoose from 'mongoose';

// A file shared in a project room. Its text lives in DocumentChunk rows.
const documentSchema = new mongoose.Schema({
    projectId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'project',
        required: true,
        index: true,
    },
    uploadedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },
    filename: { type: String, required: true, trim: true },
    mimeType: { type: String, default: 'application/octet-stream' },
    size: { type: Number, default: 0 },
    pageCount: { type: Number, default: 0 },
    chunkCount: { type: Number, default: 0 },
    characters: { type: Number, default: 0 },
    // 'embedded' = vector + keyword search, 'keyword' = keyword search only
    searchMode: { type: String, enum: ['embedded', 'keyword'], default: 'keyword' },
    embeddingModel: { type: String, default: null },
}, {
    timestamps: true,
});

const ProjectDocument = mongoose.model('ProjectDocument', documentSchema);

export default ProjectDocument;
