import mongoose from "mongoose";

async function connectionDb() {
    try {
        await mongoose.connect(process.env.MONGO_URL);
        console.log("✅ Database connected successfully");
        return true;
    } catch (err) {
        console.error("❌ Database connection failed:", err.message);
        return false;
    }
}

export default connectionDb;

