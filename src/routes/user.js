const express = require('express');
const multer = require('multer');
const { User, Distress, Vet } = require('../models');
const { auth } = require('../middleware');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { formatResponse, paginate } = require('../utils/helpers');
const { uploadToS3, deleteFromS3 } = require('../utils/s3');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new AppError('Only image files are allowed', 400), false);
    }
  },
});

// GET /user/profile - Get current user profile
router.get(
  '/profile',
  auth,
  asyncHandler(async (req, res) => {
    const user = req.user;

    let vetProfile = null;
    if (user.role === 'helper') {
      vetProfile = await Vet.findOne({ userId: user._id });
    }

    // Get stats
    const totalDistresses = await Distress.countDocuments({ userId: user._id });
    const completedDistresses = await Distress.countDocuments({
      userId: user._id,
      status: 'completed',
    });

    res.json(
      formatResponse(true, 'Profile retrieved', {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          profileImage: user.profileImage,
          location: user.location,
          isActive: user.isActive,
          createdAt: user.createdAt,
        },
        vetProfile,
        stats: {
          totalDistresses,
          completedDistresses,
        },
      })
    );
  })
);

// PUT /user/profile - Update user profile
router.put(
  '/profile',
  auth,
  upload.single('profileImage'),
  asyncHandler(async (req, res) => {
    const { name, phone, location } = req.body;
    const user = req.user;

    if (name) user.name = name;
    if (phone) user.phone = phone;
    if (location) {
      user.location = {
        type: 'Point',
        coordinates: location.coordinates || user.location.coordinates,
      };
    }

    // Handle profile image update
    if (req.file) {
      if (user.profileImage && !user.profileImage.includes('googleusercontent.com')) {
        try {
          await deleteFromS3(user.profileImage);
        } catch (err) {
          console.error('Failed to delete old profile image:', err);
        }
      }
      user.profileImage = await uploadToS3(req.file, 'profile-images');
    }

    await user.save();

    res.json(
      formatResponse(true, 'Profile updated successfully', {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          profileImage: user.profileImage,
          location: user.location,
        },
      })
    );
  })
);

// GET /user/history - Get user's distress history
router.get(
  '/history',
  auth,
  asyncHandler(async (req, res) => {
    const { page = 1, limit = 10 } = req.query;
    const { skip, limit: limitNum } = paginate(page, limit);

    const [distresses, total] = await Promise.all([
      Distress.find({ userId: req.userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate({
          path: 'selectedVet',
          populate: {
            path: 'userId',
            select: 'name profileImage',
          },
        }),
      Distress.countDocuments({ userId: req.userId }),
    ]);

    res.json(
      formatResponse(true, 'History retrieved', {
        history: distresses.map((d) => ({
          id: d._id,
          description: d.description,
          animalType: d.animalType,
          image: d.image,
          status: d.status,
          severity: d.aiResponse?.severity,
          selectedVet: d.selectedVet
            ? {
                id: d.selectedVet._id,
                name: d.selectedVet.userId?.name,
                profileImage: d.selectedVet.userId?.profileImage,
              }
            : null,
          createdAt: d.createdAt,
          completedAt: d.completedAt,
        })),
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

// PUT /user/vet-profile - Update vet profile (for helpers)
router.put(
  '/vet-profile',
  auth,
  asyncHandler(async (req, res) => {
    if (req.user.role !== 'helper') {
      throw new AppError('Only helpers can update vet profile', 403);
    }

    const {
      clinicName,
      clinicAddress,
      clinicLocation,
      specializations,
      experience,
      licenseNumber,
      availability,
      emergencyResponse,
    } = req.body;

    let vet = await Vet.findOne({ userId: req.userId });

    if (!vet) {
      vet = new Vet({ userId: req.userId });
    }

    if (clinicName !== undefined) vet.clinicName = clinicName;
    if (clinicAddress !== undefined) vet.clinicAddress = clinicAddress;
    if (clinicLocation) {
      vet.clinicLocation = {
        type: 'Point',
        coordinates: clinicLocation.coordinates,
      };
    }
    if (specializations) vet.specializations = specializations;
    if (experience !== undefined) vet.experience = experience;
    if (licenseNumber !== undefined) vet.licenseNumber = licenseNumber;
    if (availability) vet.availability = { ...vet.availability, ...availability };
    if (emergencyResponse !== undefined) vet.emergencyResponse = emergencyResponse;

    await vet.save();

    res.json(
      formatResponse(true, 'Vet profile updated successfully', {
        vetProfile: vet,
      })
    );
  })
);

module.exports = router;
