import mongoose from 'mongoose';
import Project from '../models/project.model.js';
import { can, roleOf } from '../services/permissions.js';

// Requires req.params.projectId to be a room the signed-in user belongs to.
// Attaches req.project and req.role.
export const requireProjectMember = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(projectId)) {
            return res.status(400).json({ error: 'Invalid projectId' });
        }
        const project = await Project.findOne({ _id: projectId, users: req.user._id });
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }
        req.project = project;
        req.role = roleOf(project, req.user._id);
        next();
    } catch (err) {
        next(err);
    }
};

// Use after requireProjectMember.
export const requirePermission = (action) => (req, res, next) => {
    if (!can(req.role, action)) {
        return res.status(403).json({ error: 'You do not have permission to do that' });
    }
    next();
};
