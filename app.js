import express from 'express';
import  'dotenv/config';
import morgan from 'morgan';
import userRoutes from './routes/user.routes.js';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import ProjectRoutes from './routes/project.routes.js';
import chatRoutes from './routes/chat.routes.js';

const app = express();

const CLIENT_URLS = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (CLIENT_URLS.includes(origin)) return callback(null, true);
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'Origin', 'X-Requested-With', 'Set-Cookie'],
  optionsSuccessStatus: 200,
}));

app.use(morgan('dev'));


app.use(express.json());

app.use(express.urlencoded({ extended: true }));

app.use(cookieParser())

app.use('/users', userRoutes);
app.use("/projects", ProjectRoutes);
app.use("/chat", chatRoutes);

app.use('/', (req, res) => {
  res.send('API is running...');
});
export default app;
