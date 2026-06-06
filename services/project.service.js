import Project from '../models/project.model.js';
import mongoose from "mongoose";



export const createProject = async ({ name, description, userId }) => {
  if (!name) {
    throw new Error('Project name is required');
  }

  if (!userId) {
    throw new Error('User ID is required to create a project');
  }

  const project = await Project.create({
    name,
    description: description?.trim?.() || '',
    createdBy: userId,
    users: [userId],
  });

  await project.populate(['users', 'createdBy']);
  return project;
};

export const getAllProjectByUserId = async ({ userId, search = '' }) => {
    if (!userId) {
        throw new Error('UserId is required')
    }

    const trimmedSearch = search.trim();
    const query = {
        users: userId
    };

    if (trimmedSearch) {
        query.$or = [
            { name: { $regex: trimmedSearch, $options: 'i' } },
            { description: { $regex: trimmedSearch, $options: 'i' } }
        ];
    }

    const allUserProjects = await Project.find({
        ...query
    }).populate(['users', 'createdBy']).sort({ updatedAt: -1, createdAt: -1 })

    return allUserProjects
}

export const addUsersToProject = async ({ projectId, users, userId }) => {

    if (!projectId) {
        throw new Error("projectId is required")
    }

    if (!mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error("Invalid projectId")
    }

    if (!users) {
        throw new Error("users are required")
    }

    if (!Array.isArray(users) || users.some(userId => !mongoose.Types.ObjectId.isValid(userId))) {
        throw new Error("Invalid userId(s) in users array")
    }

    if (!userId) {
        throw new Error("userId is required")
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
        throw new Error("Invalid userId")
    }


    const project = await Project.findOne({
        _id: projectId,
        users: userId
    })

    console.log(project)
    
    if (!project) {
        throw new Error("User not belong to this project")
    }

    const updatedProject = await Project.findOneAndUpdate({
        _id: projectId
    }, {
        $addToSet: {
            users: {
                $each: users
            }
        }
    }, {
        new: true
    }).populate(['users', 'createdBy'])

    return updatedProject
}

export const removeUserFromProject = async ({ projectId, userId, removerId }) => {
    if (!projectId) {
        throw new Error('projectId is required')
    }

    if (!mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error('Invalid projectId')
    }

    if (!userId) {
        throw new Error('userId is required')
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
        throw new Error('Invalid userId')
    }

    if (!removerId) {
        throw new Error('removerId is required')
    }

    if (!mongoose.Types.ObjectId.isValid(removerId)) {
        throw new Error('Invalid removerId')
    }

    const project = await Project.findOne({
        _id: projectId,
        users: removerId
    })

    if (!project) {
        throw new Error('User does not belong to this project')
    }

    const updatedProject = await Project.findOneAndUpdate(
        { _id: projectId },
        { $pull: { users: userId } },
        { new: true }
    ).populate(['users', 'createdBy'])

    return updatedProject
}

export const getProjectById = async ({ projectId, userId }) => {
    if (!projectId) {
        throw new Error("projectId is required")
    }

    if (!mongoose.Types.ObjectId.isValid(projectId)) {
        throw new Error("Invalid projectId")
    }

    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
        throw new Error("Valid userId is required")
    }

    const project = await Project.findOne({
        _id: projectId,
        users: userId
    }).populate(['users', 'createdBy'])

    if (!project) {
        throw new Error("Project not found")
    }

    return project;
}
