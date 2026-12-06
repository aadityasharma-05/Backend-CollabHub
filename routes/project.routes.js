import { body } from "express-validator";
import { Router } from "express";
import * as ProjectController from "../Controllers/project.controller.js";
import { authUser } from "../middleware/auth.js";

const router = Router();

const name = body('name').isString().trim().isLength({ min: 1, max: 80 }).withMessage('Room name must be 1-80 characters');
const description = body('description').optional().isString().isLength({ max: 500 }).withMessage('Description must be under 500 characters');

router.post('/create', authUser, name, description, ProjectController.createProject);
router.get('/all', authUser, ProjectController.getAllProjects);
router.get('/get-project/:projectId', authUser, ProjectController.getProjectByIdd);

// Invite links (registered before /:projectId routes)
router.get('/invite/:code', authUser, ProjectController.previewInvite);
router.post('/invite/:code/join', authUser, ProjectController.joinWithInvite);

// Room details
router.patch('/:projectId', authUser, name.optional(), description, ProjectController.updateProject);
router.delete('/:projectId', authUser, ProjectController.deleteProject);

// Members and roles
router.post('/:projectId/members', authUser,
    body('users').isArray({ min: 1, max: 50 }).withMessage('Choose at least one person'),
    body('role').optional().isIn(['admin', 'member', 'viewer']).withMessage('Invalid role'),
    ProjectController.addMembers);
router.patch('/:projectId/members/:memberId', authUser,
    body('role').isIn(['admin', 'member', 'viewer']).withMessage('Invalid role'),
    ProjectController.changeMemberRole);
router.delete('/:projectId/members/:memberId', authUser, ProjectController.removeMember);
router.post('/:projectId/transfer', authUser,
    body('memberId').isString().withMessage('Choose the new owner'),
    ProjectController.transferOwnership);
router.put('/:projectId/invite', authUser,
    body('enabled').optional().isBoolean(),
    body('regenerate').optional().isBoolean(),
    body('role').optional().isIn(['member', 'viewer']).withMessage('Invite links can add members or viewers'),
    ProjectController.setInvite);

// Legacy endpoints
router.put('/add-user', authUser,
    body('projectId').isString().withMessage('Project ID is required'),
    body('users').isArray({ min: 1 }).withMessage('Users must be an array of strings').bail()
        .custom((users) => users.every(user => typeof user === 'string')).withMessage('Each user must be a string'),
    ProjectController.addUserToProject);
router.put('/remove-user', authUser,
    body('projectId').isString().withMessage('Project ID is required'),
    body('userId').isString().withMessage('User ID is required'),
    ProjectController.removeUserFromProjectController);

export default router;
