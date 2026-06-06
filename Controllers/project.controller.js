import { validationResult } from 'express-validator';
import {
    createProject as createProjectService,
    getAllProjectByUserId,
    addUsersToProject,
    removeUserFromProject,
    getProjectById
} from "../services/project.service.js";

export const createProject = async (req, res) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    try {
        const { name, description } = req.body;
        const newProject = await createProjectService({ name, description, userId: req.user._id });
        return res.status(201).json(newProject);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getAllProjects = async (req, res) => {
    try {
        const allUserProjects = await getAllProjectByUserId({
            userId: req.user._id,
            search: req.query.search || ''
        });

        return res.status(200).json({
            projects: allUserProjects
        });
    } catch (err) {
        console.log(err);
        res.status(400).json({ error: err.message });
    }
};

export const addUserToProject = async (req, res) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    try {
        const { projectId, users } = req.body;

        const project = await addUsersToProject({
            projectId,
            users,
            userId: req.user._id
        });

        return res.status(200).json({
            project,
        });
    } catch (err) {
        console.log(err);
        res.status(400).json({ error: err.message });
    }
};

export const removeUserFromProjectController = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }

    try {
        const { projectId, userId } = req.body;

        const project = await removeUserFromProject({
            projectId,
            userId,
            removerId: req.user._id
        });

        return res.status(200).json({ project });
    } catch (err) {
        console.log(err);
        res.status(400).json({ error: err.message });
    }
};

export const getProjectByIdd = async (req, res) => {
    const { projectId } = req.params;

    try {
        const project = await getProjectById({
            projectId,
            userId: req.user._id
        });

        return res.status(200).json({
            project
        });
    } catch (err) {
        console.log(err);
        res.status(400).json({ error: err.message });
    }
};
