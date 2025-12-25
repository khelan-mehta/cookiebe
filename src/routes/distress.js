const express = require('express');
const { Distress, Vet, User } = require('../models');
const { auth, requireRole } = require('../middleware');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { formatResponse, calculateDistance, estimateTime, paginate } = require('../utils/helpers');

const router = express.Router();

// POST /distress/call - Create a new distress call
router.post(
  '/call',
  auth,
  asyncHandler(async (req, res) => {
    const { image, description, animalType, location } = req.body;

    if (!description) {
      throw new AppError('Description is required', 400);
    }

    if (!location || !location.coordinates) {
      throw new AppError('Location is required', 400);
    }

    const distress = await Distress.create({
      userId: req.userId,
      image,
      description,
      animalType,
      location: {
        type: 'Point',
        coordinates: location.coordinates,
        address: location.address,
      },
      status: 'broadcast',
    });

    // Find nearby available vets (within 20km)
    const nearbyVets = await Vet.find({
      'availability.isAvailable': true,
      clinicLocation: {
        $nearSphere: {
          $geometry: {
            type: 'Point',
            coordinates: location.coordinates,
          },
          $maxDistance: 20000, // 20km in meters
        },
      },
    }).populate('userId', 'name email phone profileImage');

    // Emit to socket for real-time notifications (handled in socket setup)
    if (req.app.get('io')) {
      const io = req.app.get('io');
      nearbyVets.forEach((vet) => {
        io.to(`vet_${vet._id}`).emit('new_distress', {
          distressId: distress._id,
          description,
          animalType,
          location,
          userId: req.userId,
        });
      });
    }

    res.status(201).json(
      formatResponse(true, 'Distress call created and broadcast to nearby vets', {
        distress: {
          id: distress._id,
          status: distress.status,
          createdAt: distress.createdAt,
        },
        nearbyVetsCount: nearbyVets.length,
      })
    );
  })
);

// GET /distress/:id - Get distress call details
router.get(
  '/:id',
  auth,
  asyncHandler(async (req, res) => {
    const distress = await Distress.findById(req.params.id)
      .populate('userId', 'name phone profileImage location')
      .populate({
        path: 'vetResponses.vetId',
        populate: {
          path: 'userId',
          select: 'name phone profileImage',
        },
      })
      .populate({
        path: 'selectedVet',
        populate: {
          path: 'userId',
          select: 'name phone profileImage',
        },
      });

    if (!distress) {
      throw new AppError('Distress call not found', 404);
    }

    res.json(formatResponse(true, 'Distress call retrieved', { distress }));
  })
);

// POST /distress/:id/accept - Vet accepts a distress call
router.post(
  '/:id/accept',
  auth,
  requireRole('helper'),
  asyncHandler(async (req, res) => {
    const { responseType } = req.body; // 'vet_coming' or 'user_coming'

    if (!responseType || !['vet_coming', 'user_coming'].includes(responseType)) {
      throw new AppError('Valid response type is required', 400);
    }

    const distress = await Distress.findById(req.params.id);

    if (!distress) {
      throw new AppError('Distress call not found', 404);
    }

    if (distress.status === 'completed' || distress.status === 'cancelled') {
      throw new AppError('This distress call is no longer active', 400);
    }

    const vet = await Vet.findOne({ userId: req.userId });

    if (!vet) {
      throw new AppError('Vet profile not found', 404);
    }

    // Check if vet already responded
    const existingResponse = distress.vetResponses.find(
      (r) => r.vetId.toString() === vet._id.toString()
    );

    if (existingResponse) {
      throw new AppError('You have already responded to this call', 400);
    }

    // Calculate distance and ETA
    const distance = calculateDistance(
      distress.location.coordinates[1],
      distress.location.coordinates[0],
      vet.clinicLocation.coordinates[1],
      vet.clinicLocation.coordinates[0]
    );

    const estimatedTime = estimateTime(distance);

    distress.vetResponses.push({
      vetId: vet._id,
      responseType,
      estimatedTime,
      distance: Math.round(distance * 10) / 10,
      status: 'pending',
    });

    await distress.save();

    // Notify user via socket
    if (req.app.get('io')) {
      const io = req.app.get('io');
      io.to(`user_${distress.userId}`).emit('vet_response', {
        distressId: distress._id,
        vetId: vet._id,
        vetName: req.user.name,
        responseType,
        estimatedTime,
        distance: Math.round(distance * 10) / 10,
      });
    }

    res.json(
      formatResponse(true, 'Response submitted successfully', {
        distressId: distress._id,
        response: {
          responseType,
          estimatedTime,
          distance: Math.round(distance * 10) / 10,
        },
      })
    );
  })
);

// POST /distress/:id/select - User selects a vet
router.post(
  '/:id/select',
  auth,
  asyncHandler(async (req, res) => {
    const { vetId } = req.body;

    if (!vetId) {
      throw new AppError('Vet ID is required', 400);
    }

    const distress = await Distress.findById(req.params.id);

    if (!distress) {
      throw new AppError('Distress call not found', 404);
    }

    if (distress.userId.toString() !== req.userId.toString()) {
      throw new AppError('You can only select a vet for your own distress call', 403);
    }

    if (distress.selectedVet) {
      throw new AppError('A vet has already been selected for this call', 400);
    }

    // Check if the vet responded
    const vetResponse = distress.vetResponses.find(
      (r) => r.vetId.toString() === vetId
    );

    if (!vetResponse) {
      throw new AppError('This vet has not responded to your call', 400);
    }

    distress.selectedVet = vetId;
    distress.status = 'accepted';
    vetResponse.status = 'accepted';

    // Reject other responses
    distress.vetResponses.forEach((r) => {
      if (r.vetId.toString() !== vetId) {
        r.status = 'rejected';
      }
    });

    await distress.save();

    const vet = await Vet.findById(vetId).populate('userId', 'name phone profileImage');

    // Notify selected vet
    if (req.app.get('io')) {
      const io = req.app.get('io');
      io.to(`vet_${vetId}`).emit('selected', {
        distressId: distress._id,
        userId: distress.userId,
      });
    }

    res.json(
      formatResponse(true, 'Vet selected successfully', {
        distress: {
          id: distress._id,
          status: distress.status,
          selectedVet: {
            id: vet._id,
            name: vet.userId.name,
            phone: vet.userId.phone,
            clinicName: vet.clinicName,
            responseType: vetResponse.responseType,
            estimatedTime: vetResponse.estimatedTime,
            distance: vetResponse.distance,
          },
        },
      })
    );
  })
);

// POST /distress/:id/complete - Mark distress as completed
router.post(
  '/:id/complete',
  auth,
  asyncHandler(async (req, res) => {
    const { notes } = req.body;

    const distress = await Distress.findById(req.params.id);

    if (!distress) {
      throw new AppError('Distress call not found', 404);
    }

    // Check if user is the owner or the selected vet
    const vet = await Vet.findOne({ userId: req.userId });
    const isOwner = distress.userId.toString() === req.userId.toString();
    const isSelectedVet = vet && distress.selectedVet?.toString() === vet._id.toString();

    if (!isOwner && !isSelectedVet) {
      throw new AppError('You are not authorized to complete this distress call', 403);
    }

    distress.status = 'completed';
    distress.completedAt = new Date();
    if (notes) {
      distress.notes = notes;
    }

    await distress.save();

    res.json(
      formatResponse(true, 'Distress call marked as completed', {
        distressId: distress._id,
        completedAt: distress.completedAt,
      })
    );
  })
);

// GET /distress - Get user's distress history
router.get(
  '/',
  auth,
  asyncHandler(async (req, res) => {
    const { page = 1, limit = 10, status } = req.query;
    const { skip, limit: limitNum } = paginate(page, limit);

    const query = { userId: req.userId };
    if (status) {
      query.status = status;
    }

    const [distresses, total] = await Promise.all([
      Distress.find(query)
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
      Distress.countDocuments(query),
    ]);

    res.json(
      formatResponse(true, 'Distress history retrieved', {
        distresses,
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

// GET /distress/pending - Get pending distress calls for vets
router.get(
  '/pending/list',
  auth,
  requireRole('helper'),
  asyncHandler(async (req, res) => {
    const vet = await Vet.findOne({ userId: req.userId });

    if (!vet) {
      throw new AppError('Vet profile not found', 404);
    }

    const distresses = await Distress.find({
      status: { $in: ['broadcast', 'pending'] },
      location: {
        $nearSphere: {
          $geometry: vet.clinicLocation,
          $maxDistance: 20000,
        },
      },
    })
      .populate('userId', 'name phone profileImage')
      .sort({ createdAt: -1 });

    // Add distance to each distress
    const distressesWithDistance = distresses.map((d) => {
      const distance = calculateDistance(
        d.location.coordinates[1],
        d.location.coordinates[0],
        vet.clinicLocation.coordinates[1],
        vet.clinicLocation.coordinates[0]
      );
      return {
        ...d.toObject(),
        distance: Math.round(distance * 10) / 10,
        estimatedTime: estimateTime(distance),
      };
    });

    res.json(
      formatResponse(true, 'Pending distress calls retrieved', {
        distresses: distressesWithDistance,
      })
    );
  })
);

module.exports = router;
