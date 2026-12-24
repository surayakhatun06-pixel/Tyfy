import express from 'express';
import serverless from 'serverless-http';
import { registerCatalogRoutes } from '../../server/catalogRoutes';

const app = express();
app.use(express.json({ limit: '1mb' }));

// Rewrite Netlify's /.netlify/functions/api/* path back to /api/* so all Express routes match identically
app.use((req, _res, next) => {
  const prefix = '/.netlify/functions/api';
  if (req.url.startsWith(prefix)) {
    const rest = req.url.slice(prefix.length);
    req.url = `/api${rest.startsWith('/') ? rest : rest ? `/${rest}` : ''}`;
  } else if (!req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? req.url : `/${req.url}`}`;
  }
  next();
});

registerCatalogRoutes(app);

// Support binary image responses (album covers via /api/proxy) cleanly on Netlify Functions
export const handler = serverless(app, {
  binary: ['image/*', 'audio/*', 'application/octet-stream'],
});
