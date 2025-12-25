const express = require('express');
const { Product, Vet } = require('../models');
const { auth, optionalAuth } = require('../middleware');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { formatResponse, paginate } = require('../utils/helpers');

const router = express.Router();

// GET /store - Get all products from all stores
router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { page = 1, limit = 20, category, search } = req.query;
    const { skip, limit: limitNum } = paginate(page, limit);

    const query = { available: true };

    if (category) {
      query.category = category;
    }

    if (search) {
      query.$text = { $search: search };
    }

    const [products, total] = await Promise.all([
      Product.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate({
          path: 'vetId',
          populate: {
            path: 'userId',
            select: 'name profileImage',
          },
          select: 'clinicName clinicAddress',
        }),
      Product.countDocuments(query),
    ]);

    res.json(
      formatResponse(true, 'Products retrieved', {
        products,
        pagination: {
          page: parseInt(page),
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum),
        },
      })
    );
  })
);

// GET /store/search - Search products
router.get(
  '/search',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { q, category, minPrice, maxPrice, page = 1, limit = 20 } = req.query;
    const { skip, limit: limitNum } = paginate(page, limit);

    const query = { available: true };

    if (q) {
      query.$or = [
        { name: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
      ];
    }

    if (category) {
      query.category = category;
    }

    if (minPrice || maxPrice) {
      query.price = {};
      if (minPrice) query.price.$gte = parseFloat(minPrice);
      if (maxPrice) query.price.$lte = parseFloat(maxPrice);
    }

    const [products, total] = await Promise.all([
      Product.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate({
          path: 'vetId',
          populate: {
            path: 'userId',
            select: 'name profileImage',
          },
          select: 'clinicName clinicAddress',
        }),
      Product.countDocuments(query),
    ]);

    res.json(
      formatResponse(true, 'Search results', {
        products,
        pagination: {
          page: parseInt(page),
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum),
        },
      })
    );
  })
);

// GET /store/:vetId - Get products from a specific vet's store
router.get(
  '/:vetId',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { page = 1, limit = 20 } = req.query;
    const { skip, limit: limitNum } = paginate(page, limit);

    const vet = await Vet.findById(req.params.vetId).populate('userId', 'name profileImage');

    if (!vet) {
      throw new AppError('Store not found', 404);
    }

    const query = { vetId: req.params.vetId, available: true };

    const [products, total] = await Promise.all([
      Product.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
      Product.countDocuments(query),
    ]);

    res.json(
      formatResponse(true, 'Store products retrieved', {
        store: {
          vetId: vet._id,
          vetName: vet.userId.name,
          clinicName: vet.clinicName,
          clinicAddress: vet.clinicAddress,
        },
        products,
        pagination: {
          page: parseInt(page),
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum),
        },
      })
    );
  })
);

// GET /store/categories/list - Get available categories
router.get(
  '/categories/list',
  asyncHandler(async (req, res) => {
    const categories = [
      { id: 'medicine', name: 'Medicine', icon: 'medical-bag' },
      { id: 'food', name: 'Pet Food', icon: 'food-bowl' },
      { id: 'accessories', name: 'Accessories', icon: 'collar' },
      { id: 'grooming', name: 'Grooming', icon: 'scissors' },
      { id: 'supplements', name: 'Supplements', icon: 'pill' },
      { id: 'other', name: 'Other', icon: 'dots-horizontal' },
    ];

    res.json(formatResponse(true, 'Categories retrieved', { categories }));
  })
);

module.exports = router;
