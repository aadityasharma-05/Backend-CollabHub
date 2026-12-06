import { Router } from 'express';
import path from 'path';
import multer from 'multer';
import { body } from 'express-validator';
import { authUser } from '../middleware/auth.js';
import { requireProjectMember, requirePermission } from '../middleware/projectAccess.js';
import { SUPPORTED_EXTENSIONS } from '../services/rag/extract.js';
import * as documentController from '../Controllers/document.controller.js';

const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 10);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (SUPPORTED_EXTENSIONS.includes(ext)) return cb(null, true);
        const err = new Error(`Unsupported file type. Use: ${SUPPORTED_EXTENSIONS.join(', ')}`);
        err.status = 400;
        return cb(err);
    },
});

const singleFile = (req, res, next) => upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: `File is larger than ${MAX_MB} MB` });
    }
    return res.status(err.status || 400).json({ error: err.message });
});

const router = Router();

router.get('/:projectId', authUser, requireProjectMember, documentController.listDocuments);
router.post('/:projectId', authUser, requireProjectMember, requirePermission('docs:upload'), singleFile, documentController.uploadDocument);
router.delete('/:projectId/:documentId', authUser, requireProjectMember, requirePermission('docs:upload'), documentController.deleteDocument);
router.get('/:projectId/search', authUser, requireProjectMember, documentController.searchDocuments);
router.post('/:projectId/ask',
    authUser,
    requireProjectMember,
    requirePermission('ai:use'),
    body('question').isString().trim().isLength({ min: 2, max: 2000 }).withMessage('Question is required'),
    documentController.askDocuments
);

export default router;
