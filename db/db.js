import mongoose from "mongoose";

const MAX_DELAY_MS = 30000;

async function connectionDb(attempt = 1) {
    const uri = process.env.MONGO_URL || process.env.MONGODB_URI;
    if (!uri) {
        console.error("❌ MONGO_URL is not set. Add it to the environment variables.");
        return false;
    }

    try {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
        console.log("✅ Database connected successfully");
        return true;
    } catch (err) {
        const delay = Math.min(MAX_DELAY_MS, 2000 * attempt);
        console.error(`❌ Database connection failed (attempt ${attempt}): ${err.message}. Retrying in ${delay / 1000}s`);
        await new Promise((resolve) => setTimeout(resolve, delay));
        return connectionDb(attempt + 1);
    }
}

export default connectionDb;
