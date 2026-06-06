
import { body } from "express-validator";
import { Router } from "express";
import * as ProjectController from "../Controllers/project.controller.js";
import * as authMiddleware from "../middleware/auth.js"

const router = Router() ; 

router.post('/create',
    authMiddleware.authUser,
    body('name').isString().withMessage('Name is required'),
    body('description').optional().isString().withMessage('Description must be text'),
    ProjectController.createProject 

);

router.get('/all',
    authMiddleware.authUser,
    ProjectController.getAllProjects 
);
router.put('/add-user',
    authMiddleware.authUser,
    body('projectId').isString().withMessage('Project ID is required'),
    body('users').isArray({ min: 1 }).withMessage('Users must be an array of strings').bail()
        .custom((users) => users.every(user => typeof user === 'string')).withMessage('Each user must be a string'),
    ProjectController.addUserToProject
)

router.put('/remove-user',
    authMiddleware.authUser,
    body('projectId').isString().withMessage('Project ID is required'),
    body('userId').isString().withMessage('User ID is required'),
    ProjectController.removeUserFromProjectController
)

router.get('/get-project/:projectId',
    authMiddleware.authUser,
    ProjectController.getProjectByIdd
)


export default router; 

