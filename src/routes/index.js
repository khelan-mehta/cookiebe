const express = require('express');
const authRoutes = require('./auth');
const distressRoutes = require('./distress');
const aiRoutes = require('./ai');
const storeRoutes = require('./store');
const productRoutes = require('./product');
const userRoutes = require('./user');
const locationRoutes = require('./location');

const router = express.Router();

// Health check
router.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Cookie API is running',
    timestamp: new Date().toISOString(),
  });
});

// Mount routes
router.use('/auth', authRoutes);
router.use('/distress', distressRoutes);
router.use('/ai', aiRoutes);
router.use('/store', storeRoutes);
router.use('/product', productRoutes);
router.use('/user', userRoutes);
router.use('/location', locationRoutes);

module.exports = router;
