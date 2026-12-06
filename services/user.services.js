import User from '../models/user.models.js';

export const createUser = async ({
    email, password, name
} ) => {
   if(!email || !password) {
    throw new Error("All fields are required");
   }

    const hashedPassword = await User.hashPassword(password);
    const user = await User.create({
    email,
    name: typeof name === 'string' ? name.trim().slice(0, 60) : '',
    password : hashedPassword
   }) 

   return user ; 
}   
 
export const getAllUsers = async ({ userId }) => {
    const users = await User.find({
        _id: { $ne: userId }
    }).select('email name').limit(200);
    return users;
}

export const searchUsers = async ({ query, userId, limit = 10 }) => {
    if (!query || query.trim().length === 0) {
        return [];
    }
    
    // Create a regex pattern for case-insensitive partial matching
    const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchPattern = new RegExp(escaped, 'i');
    
    const users = await User.find({
        $or: [{ email: searchPattern }, { name: searchPattern }],
        _id: { $ne: userId }
    }).select('email name').limit(Math.min(parseInt(limit, 10) || 10, 50));
    
    return users;
}