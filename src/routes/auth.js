const express = require('express');
const { OAuth2Client } = require('google-auth-library');
const { User, Vet } = require('../models');
const { auth } = require('../middleware');
const { asyncHandler, AppError } = require('../middleware/errorHandler');
const { generateToken, formatResponse } = require('../utils/helpers');
const config = require('../config');

const router = express.Router();
const googleClient = new OAuth2Client(config.google.clientId);

// POST /auth/google - Google OAuth authentication
router.post(
  '/google',
  asyncHandler(async (req, res) => {
    const { idToken } = req.body;

    if (!idToken) {
      throw new AppError('ID token is required', 400);
    }

    // Verify Google token
    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: config.google.clientId,
    });

    const payload = ticket.getPayload();
    const { sub: googleId, email, name, picture } = payload;

    // Check if user exists
    let user = await User.findOne({ email });
    let isNewUser = false;

    if (!user) {
      // Create new user
      user = await User.create({
        googleId,
        email,
        name,
        profileImage: picture,
        isRegistrationComplete: false,
      });
      isNewUser = true;
    } else if (!user.googleId) {
      // Link Google account to existing user
      user.googleId = googleId;
      if (!user.profileImage) {
        user.profileImage = picture;
      }
      await user.save();
    }

    const token = generateToken(user._id);

    res.json(
      formatResponse(true, isNewUser ? 'Registration required' : 'Login successful', {
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone,
          profileImage: user.profileImage,
          isRegistrationComplete: user.isRegistrationComplete,
        },
        isNewUser,
      })
    );
  })
);

// POST /auth/register - Complete registration with role and phone
router.post(
  '/register',
  auth,
  asyncHandler(async (req, res) => {
    const { role, phone, clinicName, clinicAddress, clinicLocation } = req.body;

    if (!role || !['user', 'helper'].includes(role)) {
      throw new AppError('Valid role is required (user or helper)', 400);
    }

    if (!phone) {
      throw new AppError('Phone number is required', 400);
    }

    const user = req.user;
    user.role = role;
    user.phone = phone;
    user.isRegistrationComplete = true;
    await user.save();

    // If helper, create Vet profile
    if (role === 'helper') {
      await Vet.create({
        userId: user._id,
        clinicName: clinicName || '',
        clinicAddress: clinicAddress || '',
        clinicLocation: clinicLocation || {
          type: 'Point',
          coordinates: [0, 0],
        },
      });
    }

    res.json(
      formatResponse(true, 'Registration completed successfully', {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone,
          profileImage: user.profileImage,
          isRegistrationComplete: user.isRegistrationComplete,
        },
      })
    );
  })
);

// GET /auth/me - Get current user
router.get(
  '/me',
  auth,
  asyncHandler(async (req, res) => {
    const user = req.user;

    let vetProfile = null;
    if (user.role === 'helper') {
      vetProfile = await Vet.findOne({ userId: user._id });
    }

    res.json(
      formatResponse(true, 'User retrieved successfully', {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone,
          profileImage: user.profileImage,
          isRegistrationComplete: user.isRegistrationComplete,
          location: user.location,
        },
        vetProfile,
      })
    );
  })
);

module.exports = router;
