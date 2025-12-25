const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');

const config = require('./config');
const connectDB = require('./config/database');
const routes = require('./routes');
const { errorHandler, notFound } = require('./middleware');
const setupSocket = require('./services/socket');

const app = express();
const server = http.createServer(app);

/* ===========================
   CORS CONFIGURATION
   (ALLOW ALL ORIGINS)
=========================== */

const corsOptions = {
  origin: true, // allow all origins dynamically
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

/* ===========================
   MIDDLEWARE
=========================== */

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging (dev only)
if (config.nodeEnv === 'development') {
  app.use((req, _res, next) => {
    console.log(`${req.method} ${req.path}`);
    next();
  });
}

/* ===========================
   SOCKET.IO
=========================== */

const io = new Server(server, {
  cors: {
    origin: true, // allow all origins
    credentials: true,
    methods: ['GET', 'POST'],
  },
});

// Make io accessible in routes
app.set('io', io);

// Setup socket handlers
setupSocket(io);

/* ===========================
   ROUTES
=========================== */

app.use('/api', routes);

/* ===========================
   ERROR HANDLING
=========================== */

app.use(notFound);
app.use(errorHandler);

/* ===========================
   SERVER START
=========================== */

const startServer = async () => {
  try {
    await connectDB();

    server.listen(config.port, () => {
      console.log(`
╔═══════════════════════════════════════════════════╗
║                                                   ║
║   🐾 Cookie API Server                             ║
║   "Every life deserves a life"                    ║
║                                                   ║
║   Server running on port ${config.port}                  ║
║   Environment: ${config.nodeEnv}                       ║
║                                                   ║
╚═══════════════════════════════════════════════════╝
      `);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();

/* ===========================
   PROCESS SAFETY
=========================== */

process.on('unhandledRejection', (err) => {
  console.error('Unhandled Rejection:', err);
  server.close(() => process.exit(1));
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  process.exit(1);
});

module.exports = { app, server, io };
