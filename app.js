import express from 'express';
import  'dotenv/config';
import morgan from 'morgan';
import userRoutes from './routes/user.routes.js';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import ProjectRoutes from './routes/project.routes.js';

const app = express();

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));

app.use(morgan('dev'));


app.use(express.json());

app.use(express.urlencoded({ extended: true }));

app.use(cookieParser())

app.use('/users', userRoutes);
app.use("/projects", ProjectRoutes);

app.use('/', (req, res) => {
  res.send('API is running...');
});
export default app;
