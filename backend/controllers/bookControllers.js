// controllers/bookControllers.js
const mongoose = require('mongoose');
const Booking = require('../models/bookModels');
const User = require('../models/userModels');
const Category = require('../models/adminModels');

// Create a new booking
exports.createBooking = async (req, res) => {
  console.log('Booking request received:', {
    body: req.body,
    user: req.user
  });

  const { categoryId, bookingDate, amount } = req.body;
  const userId = req.user?.id;

  try {
    // Basic validation
    if (!userId) {
      console.error('Unauthorized: No user ID found in request');
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (!categoryId || !bookingDate || amount === undefined) {
      console.error('Validation failed - missing required fields:', { categoryId, bookingDate, amount });
      return res.status(400).json({
        success: false,
        message: 'Category ID, booking date, and amount are required',
        received: { categoryId, bookingDate, amount }
      });
    }

    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      console.error('Invalid category ID format:', categoryId);
      return res.status(400).json({
        success: false,
        message: 'Invalid category ID format'
      });
    }

    // Validate and parse booking date
    let bookingDateObj;
    try {
      bookingDateObj = new Date(bookingDate);
      if (isNaN(bookingDateObj.getTime())) {
        throw new Error('Invalid date format');
      }
    } catch (error) {
      console.error('Invalid date format received:', bookingDate);
      return res.status(400).json({
        success: false,
        message: 'Invalid date format. Please use ISO 8601 format (e.g., YYYY-MM-DD)',
        received: bookingDate
      });
    }

    // Set time to start of day for comparison
    const currentDate = new Date();
    currentDate.setHours(0, 0, 0, 0);
    bookingDateObj.setHours(0, 0, 0, 0);

    if (bookingDateObj < currentDate) {
      console.error('Booking date is in the past:', bookingDateObj);
      return res.status(400).json({
        success: false,
        message: 'Booking date cannot be in the past'
      });
    }

    // Check if user exists
    const user = await User.findById(userId);
    if (!user) {
      console.error('User not found:', userId);
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Check if category exists and validate amount
    const category = await Category.findById(categoryId);
    if (!category) {
      console.error('Category not found:', categoryId);
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    if (parseFloat(amount) !== parseFloat(category.price)) {
      console.error('Amount mismatch:', { received: amount, expected: category.price });
      return res.status(400).json({
        success: false,
        message: `Invalid amount. Expected ${category.price} but received ${amount}`,
        expected: category.price,
        received: amount
      });
    }

    // Check for existing booking on the same date
    const existingBooking = await Booking.findOne({
      categoryId,
      bookingDate: bookingDateObj,
      status: { $ne: 'canceled' }
    });

    if (existingBooking) {
      console.error('Venue already booked for date:', { categoryId, bookingDate: bookingDateObj });
      return res.status(400).json({
        success: false,
        message: 'This venue is already booked for the selected date'
      });
    }

    // Create new booking
    const newBooking = new Booking({
      userId,
      categoryId,
      bookingDate: bookingDateObj,
      amount: parseFloat(amount),
      status: 'pending'
    });

    const savedBooking = await newBooking.save();
    console.log('Booking created successfully:', savedBooking._id);

    res.status(201).json({
      success: true,
      booking: savedBooking,
      message: 'Booking confirmed successfully. Please complete the payment within 5 days to avoid automatic cancellation.'
    });
  } catch (error) {
    console.error('Booking error:', {
      message: error.message,
      stack: error.stack,
      body: req.body,
      user: req.user
    });

    res.status(500).json({
      success: false,
      message: 'Failed to create booking',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
};

// Get bookings by category
exports.getBookingsByCategory = async (req, res) => {
  const { categoryId } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      return res.status(400).json({ success: false, message: 'Invalid categoryId' });
    }

    const bookings = await Booking.find({ categoryId })
      .populate('userId', 'firstName lastName') // Populate booker's name
      .populate('categoryId'); // Populate category details

    res.status(200).json({ success: true, bookings });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch bookings', error });
  }
};

// Get bookings by user
exports.getBookingsByUser = async (req, res) => {
  const userId = req.user.id;

  try {
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: 'Invalid userId' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const bookings = await Booking.find({ userId }).populate('categoryId');
    res.status(200).json({ success: true, bookings });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch bookings', error });
  }
};

// Cancel a booking
exports.cancelBooking = async (req, res) => {
  const { bookingId } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({ success: false, message: 'Invalid bookingId' });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    booking.status = 'canceled';
    await booking.save();

    res.status(200).json({ success: true, message: 'Booking canceled successfully', booking });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to cancel booking', error });
  }
};

// Delete a booking
exports.deleteBooking = async (req, res) => {
  const { bookingId } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({ success: false, message: 'Invalid bookingId' });
    }

    const booking = await Booking.findByIdAndDelete(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    res.status(200).json({ success: true, message: 'Booking deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to delete booking', error });
  }
};

// Get all bookings (admin only)
exports.getAllBookings = async (req, res) => {
  try {
    if (!req.user.isAdmin) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const bookings = await Booking.find()
      .populate('categoryId')
      .populate('userId', 'firstName lastName'); // Populate booker's name

    res.status(200).json({ success: true, bookings });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch bookings', error });
  }
};
