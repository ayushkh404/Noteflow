
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');

// Initialize Supabase client
require('./database/supabase');

const authRouter = require('./routes/auth');
const notesRouter = require('./routes/notes');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  process.env.CLIENT_URL,
].filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS policy.'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type'],
  })
);

app.use(express.json({ limit: '1mb' }));

app.use('/api/auth', authRouter);
app.use('/api/notes', notesRouter);

app.use((req, res) => {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'Invalid JSON in request body.',
    });
  }

  if (err.message === 'Origin not allowed by CORS policy.') {
    return res.status(403).json({ error: err.message });
  }

  console.error('Server error:', err.message);
  res.status(500).json({
    error: 'An internal server error occurred. Please try again.',
  });
});

app.listen(PORT, () => {
  console.log(`NoteFlow backend running at http://localhost:${PORT}`);
});
