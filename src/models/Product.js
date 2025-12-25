const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    vetId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vet',
      required: true,
    },
    name: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    price: {
      type: Number,
      required: [true, 'Price is required'],
      min: 0,
    },
    image: {
      type: String, // S3 URL
    },
    category: {
      type: String,
      enum: ['medicine', 'food', 'accessories', 'grooming', 'supplements', 'other'],
      default: 'other',
    },
    available: {
      type: Boolean,
      default: true,
    },
    stock: {
      type: Number,
      default: 0,
    },
    requiresPrescription: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
productSchema.index({ vetId: 1 });
productSchema.index({ name: 'text', description: 'text' });
productSchema.index({ category: 1, available: 1 });

module.exports = mongoose.model('Product', productSchema);
