const express = require('express');
const cors = require('cors');

const config = require('./config');
const connectDB = require('./config/database');
const routes = require('./routes');
const { errorHandler, notFound } = require('./middleware');

const app = express();

/* ===========================
   CORS
=========================== */

app.use(cors({
  origin: true,
  credentials: true,
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/* ===========================
   ROUTES
=========================== */

app.get('/', (req, res) => {
  res.json({ status: 'API running' });
});

app.use('/api', routes);

/* ===========================
   ERRORS
=========================== */

app.use(notFound);
app.use(errorHandler);

/* ===========================
   DB (safe for serverless)
=========================== */

connectDB();

/* ===========================
   EXPORT (NO listen)
=========================== */

module.exports = app;
