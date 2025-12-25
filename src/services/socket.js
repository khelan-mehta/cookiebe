const jwt = require('jsonwebtoken');
const config = require('../config');
const { User, Vet } = require('../models');

const setupSocket = (io) => {
  // Authentication middleware for socket connections
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.query.token;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = jwt.verify(token, config.jwt.secret);
      const user = await User.findById(decoded.userId);

      if (!user || !user.isActive) {
        return next(new Error('User not found or inactive'));
      }

      socket.user = user;
      socket.userId = user._id;

      // If helper, get vet profile
      if (user.role === 'helper') {
        const vet = await Vet.findOne({ userId: user._id });
        if (vet) {
          socket.vetId = vet._id;
        }
      }

      next();
    } catch (error) {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.userId}`);

    // Join user-specific room
    socket.join(`user_${socket.userId}`);

    // If vet, join vet-specific room
    if (socket.vetId) {
      socket.join(`vet_${socket.vetId}`);
      console.log(`Vet joined room: vet_${socket.vetId}`);
    }

    // Handle location updates
    socket.on('location_update', async (data) => {
      try {
        const { coordinates, distressId } = data;

        // Update user location in database
        await User.findByIdAndUpdate(socket.userId, {
          location: {
            type: 'Point',
            coordinates,
          },
        });

        // Broadcast to relevant parties
        if (distressId) {
          socket.to(`distress_${distressId}`).emit('location_updated', {
            userId: socket.userId,
            coordinates,
            timestamp: new Date(),
          });
        }
      } catch (error) {
        console.error('Location update error:', error);
      }
    });

    // Join distress tracking room
    socket.on('join_distress', (distressId) => {
      socket.join(`distress_${distressId}`);
      console.log(`User ${socket.userId} joined distress room: ${distressId}`);
    });

    // Leave distress tracking room
    socket.on('leave_distress', (distressId) => {
      socket.leave(`distress_${distressId}`);
    });

    // Vet availability toggle
    socket.on('toggle_availability', async (isAvailable) => {
      if (socket.vetId) {
        await Vet.findByIdAndUpdate(socket.vetId, {
          'availability.isAvailable': isAvailable,
        });

        socket.emit('availability_updated', { isAvailable });
      }
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      console.log(`User disconnected: ${socket.userId}`);
    });
  });

  return io;
};

module.exports = setupSocket;
