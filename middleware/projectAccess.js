import mongoose from 'mongoose';
import Project from '../models/project.model.js';

// Requires req.params.projectId to be a project the signed-in user belongs to.
export const requireProjectMember = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(projectId)) {
            return res.status(400).json({ error: 'Invalid projectId' });
        }
        const isMember = await Project.exists({ _id: projectId, users: req.user._id });
        if (!isMember) {
            return res.status(404).json({ error: 'Project not found' });
        }
        next();
    } catch (err) {
        next(err);
    }
};
