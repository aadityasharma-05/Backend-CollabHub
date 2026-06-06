import User from '../models/user.models.js';

export const createUser = async ({
    email, password
} ) => {
   if(!email || !password) {
    throw new Error("All fields are required");
   }

    const hashedPassword = await User.hashPassword(password);
    const user = await User.create({
    email,
    password : hashedPassword
   }) 

   return user ; 
}   
 
export const getAllUsers = async ({ userId }) => {
    const users = await User.find({
        _id: { $ne: userId }
    });
    return users;
}

export const searchUsers = async ({ query, userId, limit = 10 }) => {
    if (!query || query.trim().length === 0) {
        return [];
    }
    
    // Create a regex pattern for case-insensitive partial matching
    const searchPattern = new RegExp(query.trim(), 'i');
    
    const users = await User.find({
        email: searchPattern,
        _id: { $ne: userId }
    }).limit(parseInt(limit));
    
    return users;
}