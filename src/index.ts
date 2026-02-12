import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// Import routes
import generateRouter from './routes/generate';
import updateRouter from './routes/update';
import openRouter from './routes/open';
import clickRouter from './routes/click';
import unsubscribeRouter from './routes/unsubscribe';

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API routes (protected by API key)
app.use('/api/generate', generateRouter);
app.use('/track', updateRouter);           // Update tracking: PUT /track/:tracking_id

// Tracking routes (public, called from emails)
app.use('/track/open', openRouter);         // Open tracking: /track/open/:tracking_id.gif
app.use('/track/click', clickRouter);       // Click tracking: /track/click/:tracking_id/:link_id
app.use('/unsubscribe', unsubscribeRouter); // Unsubscribe: /unsubscribe/:token

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handler
app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Start server
app.listen(Number(PORT),'0.0.0.0', () => {
  console.log(`🚀 Tracking API running on http://localhost:${PORT}`);
  console.log(`
Endpoints:
  Health:      GET  /health
  Generate:    POST /api/generate (requires API key)
  Update:      PUT  /track/:tracking_id (requires API key)
  Open Track:  GET  /track/open/:tracking_id.gif
  Click Track: GET  /track/click/:tracking_id/:link_id
  Unsubscribe: GET  /unsubscribe/:token
  `);
});

export default app;
