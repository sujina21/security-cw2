const axios = require('axios');
const mongoose = require('mongoose');
const Booking = require('../models/bookModels');
const Payment = require('../models/paymentModels');
const User = require('../models/userModels');
const { initiatePayment, lookupPayment } = require('../utils/khaltiService');
const { logger } = require('../logger');

// Validate payment parameters
const validatePaymentParams = (params) => {
  const { amount, purchase_order_id, name, email } = params;
  
  if (!amount || amount <= 0) {
    throw new Error('Invalid amount');
  }
  
  if (!purchase_order_id) {
    throw new Error('Order ID required');
  }
  
  if (!name || !email) {
    throw new Error('Customer information required');
  }
};

// Controller to initiate Khalti payment for a booking
const initiateKhaltiPayment = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { return_url } = req.body;

    // Find the booking and populate user data
    const booking = await Booking.findById(bookingId)
      .populate('userId', 'firstName lastName email phone')
      .populate('categoryId', 'name');

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    if (booking.paymentStatus === 'paid') {
      return res.status(400).json({
        success: false,
        message: 'Booking already paid'
      });
    }

    // Get user data
    const user = booking.userId;
    const category = booking.categoryId;
    
    // Convert amount to paisa (Khalti expects amount in paisa)
    const amountInPaisa = Math.round(booking.amount * 100);
    
    const finalReturnUrl = return_url || `${process.env.FRONTEND_URL}/payment-success`;

    // Validate payment parameters
    const paymentParams = {
      name: `${user.firstName} ${user.lastName}`,
      email: user.email,
      phone: user.phone,
      amount: amountInPaisa,
      purchase_order_id: booking._id.toString(),
      purchase_order_name: `Venue Booking - ${category.name}`,
      return_url: finalReturnUrl,
    };

    validatePaymentParams(paymentParams);

    const paymentInit = await initiatePayment(paymentParams);

    // Store pidx in booking for verification
    booking.paymentDetails = booking.paymentDetails || {};
    booking.paymentDetails.khaltiPidx = paymentInit.pidx;
    await booking.save();

    // Create payment record
    const payment = new Payment({
      booking: booking._id,
      user: user._id,
      category: category._id,
      type: 'booking',
      amount: booking.amount,
      status: 'pending',
      transactionId: paymentInit.pidx,
      paymentMethod: 'khalti',
      metadata: {
        categoryName: category.name,
        bookingDate: booking.bookingDate,
      },
    });
    await payment.save();

    logger.info(`Khalti payment initiated for booking ${booking._id}`, {
      bookingId: booking._id,
      userId: user._id,
      amount: booking.amount,
      pidx: paymentInit.pidx
    });

    res.status(201).json({
      success: true,
      message: 'Khalti payment initiated. Complete payment using the provided URL.',
      payment_url: paymentInit.payment_url,
      pidx: paymentInit.pidx,
    });
  } catch (error) {
    logger.error('Error initiating Khalti payment:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to initiate payment',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

// Controller to verify Khalti payment
const verifyKhaltiPayment = async (req, res) => {
  const useTransaction = process.env.NODE_ENV === 'production';
  const session = useTransaction ? await mongoose.startSession() : null;

  if (useTransaction) {
    await session.startTransaction();
  }

  try {
    const { bookingId } = req.params;
    const { pidx } = req.query;

    if (!pidx) {
      if (useTransaction) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(400).json({
        success: false,
        message: 'Payment ID (pidx) is required'
      });
    }

    const booking = await Booking.findById(bookingId)
      .populate('userId', 'firstName lastName email')
      .populate('categoryId', 'name');

    if (!booking) {
      if (useTransaction) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(404).json({
        success: false,
        message: 'Booking not found'
      });
    }

    if (booking.paymentStatus === 'paid') {
      if (useTransaction) {
        await session.commitTransaction();
        session.endSession();
      }
      return res.status(200).json({
        success: true,
        message: 'Payment already verified',
        booking: {
          _id: booking._id,
          status: booking.status,
          paymentStatus: booking.paymentStatus,
        },
        redirectUrl: `${process.env.FRONTEND_URL}/bookings/${booking._id}?payment=success`,
      });
    }

    // Check if payment has expired (30 minutes from booking creation)
    const paymentExpiryTime = new Date(booking.createdAt.getTime() + 30 * 60 * 1000); // 30 minutes
    if (new Date() > paymentExpiryTime) {
      if (useTransaction) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(400).json({
        success: false,
        message: 'Payment session has expired. Please create a new booking.',
        redirectUrl: `${process.env.FRONTEND_URL}/categories/${booking.categoryId._id}/book?expired=true`,
      });
    }

    // Verify payment with Khalti
    const lookup = await lookupPayment(pidx);
    
    if (lookup.status === 'Completed') {
      // Update booking status
      booking.status = 'confirmed';
      booking.paymentStatus = 'paid';
      booking.paymentDetails = {
        ...booking.paymentDetails,
        paymentMethod: 'khalti',
        paymentDate: new Date(),
        pidx: pidx,
      };
      
      if (useTransaction) {
        booking.session(session);
      }
      await booking.save();

      // Update payment record
      const payment = await Payment.findOne({ transactionId: pidx });
      if (payment) {
        payment.status = 'completed';
        payment.paidAt = new Date();
        if (useTransaction) {
          payment.session(session);
        }
        await payment.save();
      }

      if (useTransaction) {
        await session.commitTransaction();
        session.endSession();
      }

      logger.info(`Khalti payment verified for booking ${booking._id}`, {
        bookingId: booking._id,
        userId: booking.userId._id,
        amount: booking.amount,
        pidx: pidx
      });

      res.json({
        success: true,
        message: 'Payment verified successfully',
        booking: {
          _id: booking._id,
          status: booking.status,
          paymentStatus: booking.paymentStatus,
        },
        transaction: {
          _id: payment?._id,
          amount: payment?.amount,
          status: payment?.status,
        },
        redirectUrl: `${process.env.FRONTEND_URL}/bookings/${booking._id}?payment=success`,
      });
    } else {
      if (useTransaction) {
        await session.abortTransaction();
        session.endSession();
      }

      logger.warn(`Khalti payment verification failed for booking ${booking._id}`, {
        bookingId: booking._id,
        pidx: pidx,
        status: lookup.status
      });

      res.status(400).json({
        success: false,
        message: 'Payment not completed',
        status: lookup.status,
      });
    }
  } catch (error) {
    if (useTransaction) {
      await session.abortTransaction();
      session.endSession();
    }
    
    logger.error('Error verifying Khalti payment:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to verify payment',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

module.exports = {
  initiateKhaltiPayment,
  verifyKhaltiPayment,
  validatePaymentParams,
};
