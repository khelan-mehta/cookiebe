const express = require('express');
const multer = require('multer');
const { Product, Vet } = require('../models');
const { auth, requireRole } = require('../middleware');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { formatResponse, paginate } = require('../utils/helpers');
const { uploadToS3, deleteFromS3, getSignedUploadUrl } = require('../utils/s3');

const router = express.Router();

// Multer configuration for memory storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new AppError('Only image files are allowed', 400), false);
    }
  },
});

// GET /product/my-products - Get vet's own products
router.get(
  '/my-products',
  auth,
  requireRole('helper'),
  asyncHandler(async (req, res) => {
    const { page = 1, limit = 20, includeUnavailable } = req.query;
    const { skip, limit: limitNum } = paginate(page, limit);

    const vet = await Vet.findOne({ userId: req.userId });

    if (!vet) {
      throw new AppError('Vet profile not found', 404);
    }

    const query = { vetId: vet._id };
    if (!includeUnavailable) {
      query.available = true;
    }

    const [products, total] = await Promise.all([
      Product.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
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

// POST /product - Create a new product
router.post(
  '/',
  auth,
  requireRole('helper'),
  upload.single('image'),
  asyncHandler(async (req, res) => {
    const { name, description, price, category, stock, requiresPrescription } = req.body;

    if (!name || !price) {
      throw new AppError('Name and price are required', 400);
    }

    const vet = await Vet.findOne({ userId: req.userId });

    if (!vet) {
      throw new AppError('Vet profile not found', 404);
    }

    let imageUrl = null;
    if (req.file) {
      imageUrl = await uploadToS3(req.file, 'product-images');
    }

    const product = await Product.create({
      vetId: vet._id,
      name,
      description,
      price: parseFloat(price),
      image: imageUrl,
      category: category || 'other',
      stock: parseInt(stock) || 0,
      requiresPrescription: requiresPrescription === 'true' || requiresPrescription === true,
      available: true,
    });

    res.status(201).json(
      formatResponse(true, 'Product created successfully', {
        product,
      })
    );
  })
);

// GET /product/upload-url - Get signed URL for image upload
router.get(
  '/upload-url',
  auth,
  requireRole('helper'),
  asyncHandler(async (req, res) => {
    const { filename, contentType } = req.query;

    if (!filename || !contentType) {
      throw new AppError('Filename and contentType are required', 400);
    }

    const { signedUrl, publicUrl } = await getSignedUploadUrl(
      'product-images',
      filename,
      contentType
    );

    res.json(
      formatResponse(true, 'Upload URL generated', {
        signedUrl,
        publicUrl,
      })
    );
  })
);

// PUT /product/:id - Update a product
router.put(
  '/:id',
  auth,
  requireRole('helper'),
  upload.single('image'),
  asyncHandler(async (req, res) => {
    const { name, description, price, category, stock, available, requiresPrescription } = req.body;

    const vet = await Vet.findOne({ userId: req.userId });

    if (!vet) {
      throw new AppError('Vet profile not found', 404);
    }

    const product = await Product.findOne({
      _id: req.params.id,
      vetId: vet._id,
    });

    if (!product) {
      throw new AppError('Product not found or you do not have permission to edit it', 404);
    }

    // Update fields if provided
    if (name) product.name = name;
    if (description !== undefined) product.description = description;
    if (price) product.price = parseFloat(price);
    if (category) product.category = category;
    if (stock !== undefined) product.stock = parseInt(stock);
    if (available !== undefined) product.available = available === 'true' || available === true;
    if (requiresPrescription !== undefined) {
      product.requiresPrescription = requiresPrescription === 'true' || requiresPrescription === true;
    }

    // Handle image update
    if (req.file) {
      // Delete old image if exists
      if (product.image) {
        try {
          await deleteFromS3(product.image);
        } catch (err) {
          console.error('Failed to delete old image:', err);
        }
      }
      product.image = await uploadToS3(req.file, 'product-images');
    }

    await product.save();

    res.json(
      formatResponse(true, 'Product updated successfully', {
        product,
      })
    );
  })
);

// DELETE /product/:id - Delete a product
router.delete(
  '/:id',
  auth,
  requireRole('helper'),
  asyncHandler(async (req, res) => {
    const vet = await Vet.findOne({ userId: req.userId });

    if (!vet) {
      throw new AppError('Vet profile not found', 404);
    }

    const product = await Product.findOne({
      _id: req.params.id,
      vetId: vet._id,
    });

    if (!product) {
      throw new AppError('Product not found or you do not have permission to delete it', 404);
    }

    // Delete image from S3
    if (product.image) {
      try {
        await deleteFromS3(product.image);
      } catch (err) {
        console.error('Failed to delete image:', err);
      }
    }

    await Product.findByIdAndDelete(req.params.id);

    res.json(formatResponse(true, 'Product deleted successfully'));
  })
);

// GET /product/:id - Get single product details
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const product = await Product.findById(req.params.id).populate({
      path: 'vetId',
      populate: {
        path: 'userId',
        select: 'name profileImage phone',
      },
      select: 'clinicName clinicAddress clinicLocation',
    });

    if (!product) {
      throw new AppError('Product not found', 404);
    }

    res.json(
      formatResponse(true, 'Product retrieved', {
        product,
      })
    );
  })
);

module.exports = router;
