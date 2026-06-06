import mongoose from 'mongoose';


const projectSchema = new mongoose.Schema({
    name: {
        type: String,
        lowercase: true,
        required: true,
        trim: true,
    },
    description: {
        type: String,
        trim: true,
        default: '',
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },

    users: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        }
    ],

}, {
    timestamps: true,
})

projectSchema.index({ users: 1, name: 1 });
projectSchema.index({ createdBy: 1, createdAt: -1 });


const Project = mongoose.model('project', projectSchema)


export default Project;
