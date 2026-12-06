import jwt from "jsonwebtoken";
import User from "../models/user.models.js";

export const authUser = async (req, res, next) => {
    try {
        const token = req.cookies?.token || req.headers?.authorization?.split(' ')[1];

        if (!token) {
            return res.status(401).json({ error: 'Unauthorized User - No token provided' });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (!decoded?.id) {
            return res.status(401).json({ error: 'Invalid token' });
        }

        const user = await User.findById(decoded.id).select('_id email name');
        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        req.user = user;
        next();
    } catch (error) {
        console.log('Auth error:', error.message);
        return res.status(401).json({ error: 'Unauthorized User - Invalid token' });
    }
};
