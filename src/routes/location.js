const express = require('express');
const { User, Vet, Distress } = require('../models');
const { auth } = require('../middleware');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { formatResponse, calculateDistance, estimateTime } = require('../utils/helpers');

const router = express.Router();

// POST /location/update - Update user's current location
router.post(
  '/update',
  auth,
  asyncHandler(async (req, res) => {
    const { coordinates } = req.body;

    if (!coordinates || !Array.isArray(coordinates) || coordinates.length !== 2) {
      throw new AppError('Valid coordinates [longitude, latitude] are required', 400);
    }

    const [longitude, latitude] = coordinates;

    if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
      throw new AppError('Invalid coordinates range', 400);
    }

    const user = req.user;
    user.location = {
      type: 'Point',
      coordinates,
    };
    await user.save();

    // If user has an active distress call, emit location update
    const activeDistress = await Distress.findOne({
      userId: user._id,
      status: { $in: ['accepted', 'in_progress'] },
    });

    if (activeDistress && req.app.get('io')) {
      const io = req.app.get('io');
      if (activeDistress.selectedVet) {
        io.to(`vet_${activeDistress.selectedVet}`).emit('user_location_update', {
          distressId: activeDistress._id,
          coordinates,
        });
      }
    }

    // If helper, update vet profile location too
    if (user.role === 'helper') {
      await Vet.findOneAndUpdate(
        { userId: user._id },
        {
          clinicLocation: {
            type: 'Point',
            coordinates,
          },
        }
      );

      // Check if vet is responding to any distress
      const respondingDistress = await Distress.findOne({
        selectedVet: { $exists: true },
        status: { $in: ['accepted', 'in_progress'] },
        'vetResponses.vetId': await Vet.findOne({ userId: user._id }).then((v) => v?._id),
      });

      if (respondingDistress && req.app.get('io')) {
        const io = req.app.get('io');
        io.to(`user_${respondingDistress.userId}`).emit('vet_location_update', {
          distressId: respondingDistress._id,
          coordinates,
        });
      }
    }

    res.json(
      formatResponse(true, 'Location updated', {
        location: {
          type: 'Point',
          coordinates,
        },
      })
    );
  })
);

// GET /location/nearby-vets - Get nearby available vets
router.get(
  '/nearby-vets',
  auth,
  asyncHandler(async (req, res) => {
    const { longitude, latitude, maxDistance = 20000 } = req.query;

    let coords;
    if (longitude && latitude) {
      coords = [parseFloat(longitude), parseFloat(latitude)];
    } else if (req.user.location?.coordinates) {
      coords = req.user.location.coordinates;
    } else {
      throw new AppError('Location is required', 400);
    }

    const vets = await Vet.find({
      'availability.isAvailable': true,
      clinicLocation: {
        $nearSphere: {
          $geometry: {
            type: 'Point',
            coordinates: coords,
          },
          $maxDistance: parseInt(maxDistance),
        },
      },
    }).populate('userId', 'name phone profileImage');

    const vetsWithDistance = vets.map((vet) => {
      const distance = calculateDistance(
        coords[1],
        coords[0],
        vet.clinicLocation.coordinates[1],
        vet.clinicLocation.coordinates[0]
      );

      return {
        id: vet._id,
        name: vet.userId.name,
        phone: vet.userId.phone,
        profileImage: vet.userId.profileImage,
        clinicName: vet.clinicName,
        clinicAddress: vet.clinicAddress,
        location: vet.clinicLocation,
        distance: Math.round(distance * 10) / 10,
        estimatedTime: estimateTime(distance),
        rating: vet.rating,
        specializations: vet.specializations,
        emergencyResponse: vet.emergencyResponse,
      };
    });

    res.json(
      formatResponse(true, 'Nearby vets retrieved', {
        vets: vetsWithDistance,
        searchLocation: coords,
      })
    );
  })
);

// GET /location/tracking/:distressId - Get tracking info for a distress call
router.get(
  '/tracking/:distressId',
  auth,
  asyncHandler(async (req, res) => {
    const distress = await Distress.findById(req.params.distressId)
      .populate('userId', 'name phone location')
      .populate({
        path: 'selectedVet',
        populate: {
          path: 'userId',
          select: 'name phone location',
        },
      });

    if (!distress) {
      throw new AppError('Distress call not found', 404);
    }

    // Check authorization
    const vet = await Vet.findOne({ userId: req.userId });
    const isOwner = distress.userId._id.toString() === req.userId.toString();
    const isSelectedVet = vet && distress.selectedVet?._id.toString() === vet._id.toString();

    if (!isOwner && !isSelectedVet) {
      throw new AppError('You are not authorized to track this distress call', 403);
    }

    const vetResponse = distress.vetResponses.find(
      (r) => r.vetId.toString() === distress.selectedVet?._id.toString()
    );

    let trackingInfo = {
      distressId: distress._id,
      status: distress.status,
      mode: vetResponse?.responseType,
    };

    if (vetResponse?.responseType === 'vet_coming') {
      // Vet is coming to user
      trackingInfo.origin = distress.selectedVet?.clinicLocation;
      trackingInfo.destination = distress.location;
      trackingInfo.originLabel = 'Vet Location';
      trackingInfo.destinationLabel = 'Your Location';
    } else {
      // User is going to vet
      trackingInfo.origin = distress.location;
      trackingInfo.destination = distress.selectedVet?.clinicLocation;
      trackingInfo.originLabel = 'Your Location';
      trackingInfo.destinationLabel = 'Clinic';
    }

    // Calculate current distance and ETA
    if (trackingInfo.origin && trackingInfo.destination) {
      const distance = calculateDistance(
        trackingInfo.origin.coordinates[1],
        trackingInfo.origin.coordinates[0],
        trackingInfo.destination.coordinates[1],
        trackingInfo.destination.coordinates[0]
      );

      trackingInfo.distance = Math.round(distance * 10) / 10;
      trackingInfo.estimatedTime = estimateTime(distance);
    }

    res.json(formatResponse(true, 'Tracking info retrieved', { tracking: trackingInfo }));
  })
);

module.exports = router;
