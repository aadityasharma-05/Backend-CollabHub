import User from '../models/user.models.js';
import * as userServices from '../services/user.services.js';
import { validationResult } from 'express-validator';

export const createUserController = async (req, res) => {
   const errors = validationResult(req);
   if (!errors.isEmpty()) {
       return res.status(400).json({ errors: errors.array() });
   }
   try {
       const user = await userServices.createUser(req.body);
       const token = user.generateJwtToken();
       
       return res.status(201).json({ 
           user: {
               _id: user._id,
               email: user.email,
               name: user.name || ''
           },
           token 
       });
   } catch (error) {
       if (error?.code === 11000) {
           return res.status(409).json({ message: 'An account with this email already exists' });
       }
       console.error('Register error:', error);
       return res.status(500).json({ message: error.message });
   }
};

export const loginUserController = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    const email = req.body.email?.trim().toLowerCase();
    const password = req.body.password;
    if (!email || !password) {
        return res.status(400).json({ message: "Email and password are required" });
    }
    try {
        const user = await User.findOne({ email }).select("+password"); 
        if (!user) {
            return res.status(401).json({ message: "Invalid email or password" });
        }   
        const isMatch = await user.isValidPassword(password);
        if (!isMatch) {
            return res.status(401).json({ message: "Invalid email or password" });
        }
        const token = user.generateJwtToken();
        return res.status(200).json({ 
            user: {
                _id: user._id,
                email: user.email,
                name: user.name || ''
            },
            token 
        });
    } catch (error) {
        console.error('Login error:', error);
        return res.status(500).json({ message: error.message });
    }
};

export const profileController = async (req, res) => {
  try {
    res.status(200).json({
      user: req.user
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

export const logoutController = async (req, res) =>{
    try {
        res.clearCookie('token');
        res.status(200).json({ message : "User logged out successfully" });
    } catch (error) {
        console.error('Logout error:', error);
        res.status(500).json({ message: 'Failed to logout user' });
    }
}

export const getAllUsersController = async (req, res) => {
    try {
        const allUsers = await userServices.getAllUsers({ userId: req.user._id });

        return res.status(200).json({
            users: allUsers
        })

    } catch (err) {

        console.log(err)

        res.status(400).json({ error: err.message })

    }
}

export const searchUsersController = async (req, res) => {
    try {
        const { query, limit = 10 } = req.query;
        
        if (!query) {
            return res.status(400).json({ error: 'Query parameter is required' });
        }
        
        const users = await userServices.searchUsers({ 
            query, 
            userId: req.user._id,
            limit 
        });

        return res.status(200).json({
            users,
            count: users.length
        });

    } catch (error) {
        console.error('Search error:', error);
        res.status(500).json({ error: error.message });
    }
}


export const updateProfileController = async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : null;
    if (name === null || name.length > 60) {
        return res.status(400).json({ error: 'Name must be text up to 60 characters' });
    }
    try {
        const user = await User.findByIdAndUpdate(req.user._id, { $set: { name } }, { new: true }).select('_id email name');
        return res.status(200).json({ user });
    } catch (error) {
        console.error('Profile update error:', error);
        return res.status(500).json({ error: 'Could not update your profile' });
    }
};
