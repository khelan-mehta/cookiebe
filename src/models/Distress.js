const mongoose = require('mongoose');

const vetResponseSchema = new mongoose.Schema({
  vetId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vet',
    required: true,
  },
  responseType: {
    type: String,
    enum: ['vet_coming', 'user_coming'],
    required: true,
  },
  estimatedTime: {
    type: Number, // in minutes
  },
  distance: {
    type: Number, // in kilometers
  },
  respondedAt: {
    type: Date,
    default: Date.now,
  },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'rejected', 'completed'],
    default: 'pending',
  },
});

const distressSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    image: {
      type: String, // S3 URL
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
    },
    animalType: {
      type: String,
      trim: true,
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number],
        required: true,
      },
      address: {
        type: String,
      },
    },
    aiResponse: {
      similarCases: [{
        caseId: mongoose.Schema.Types.ObjectId,
        similarity: Number,
        summary: String,
      }],
      immediateGuidance: {
        type: String,
      },
      severity: {
        type: String,
        enum: ['low', 'medium', 'high', 'critical'],
      },
      previousContactReference: {
        type: String,
      },
      analyzedAt: {
        type: Date,
      },
    },
    vetResponses: [vetResponseSchema],
    selectedVet: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vet',
    },
    status: {
      type: String,
      enum: ['pending', 'broadcast', 'accepted', 'in_progress', 'completed', 'cancelled'],
      default: 'pending',
    },
    completedAt: {
      type: Date,
    },
    notes: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

// Index for geospatial queries
distressSchema.index({ location: '2dsphere' });
distressSchema.index({ userId: 1, createdAt: -1 });
distressSchema.index({ status: 1 });

module.exports = mongoose.model('Distress', distressSchema);
