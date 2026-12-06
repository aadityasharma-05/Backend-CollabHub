import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

    const userSchema = new mongoose.Schema({

        email : { type: String, required: true, unique: true  , trim : true, lowercase : true ,
            minLength : [5 , "Email must be at least 5 characters long"] },
        
        // Optional display name shown in rooms instead of the email
        name : { type: String, trim: true, default: '', maxLength: [60, "Name must be at most 60 characters"] },

        password : { type: String , select : false ,
            minLength: [8 , "Password must be at least 8 characters long"],
        } 

    });
    
userSchema.statics.hashPassword = async function(password) {
   return await bcrypt.hash(password, 10);
}

userSchema.methods.isValidPassword = async function(password) {
    if (!this.password) return false;
    return await bcrypt.compare(password, this.password);
}

userSchema.methods.generateJwtToken = function() {
     return jwt.sign({email : this.email , id : this._id}, process.env.JWT_SECRET, 
        { expiresIn : "24h" });
}

const User = mongoose.model('User', userSchema);
    
export default User;