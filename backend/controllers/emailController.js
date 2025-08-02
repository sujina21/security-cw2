const { logger } = require('../logger');
const { sendEmail } = require('../utils/emailService');

/**
 * @desc    Send welcome email to new users
 * @route   POST /api/email/welcome
 * @access  Public
 */
exports.sendWelcomeEmail = async (req, res) => {
    try {
        const { email, name } = req.body;

        if (!email || !name) {
            logger.warn('Missing required fields for welcome email');
            return res.status(400).json({
                success: false,
                message: 'Please provide both email and name'
            });
        }

        const emailContent = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h1 style="color: #4a6baf;">Welcome to Venue Booking!</h1>
                <p>Hello ${name},</p>
                <p>Thank you for registering with us. We're excited to have you on board!</p>
                <p>Start exploring our venues and book your perfect event space today.</p>
                <div style="margin: 30px 0;">
                    <a href="${process.env.FRONTEND_URL || 'http://localhost:3000'}" 
                       style="background-color: #4a6baf; color: white; padding: 10px 20px; 
                              text-decoration: none; border-radius: 5px; display: inline-block;">
                        Explore Venues
                    </a>
                </div>
                <p>Best regards,<br>The Venue Booking Team</p>
                <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
                <p style="font-size: 12px; color: #777;">
                    If you didn't create an account, please ignore this email.
                </p>
            </div>
        `;

        await sendEmail(email, name, 'Welcome to Venue Booking', emailContent);

        logger.info(`Welcome email sent to ${email}`);

        res.status(200).json({
            success: true,
            message: 'Welcome email sent successfully'
        });

    } catch (error) {
        logger.error('Error sending welcome email:', {
            error: error.message,
            email: req.body.email
        });

        res.status(500).json({
            success: false,
            message: 'Failed to send welcome email',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};

/**
 * @desc    Send booking confirmation email
 * @route   POST /api/email/booking-confirmation
 * @access  Private
 */
exports.sendBookingConfirmation = async (req, res) => {
    try {
        const { email, name, bookingDetails } = req.body;

        if (!email || !name || !bookingDetails) {
            return res.status(400).json({
                success: false,
                message: 'Missing required fields'
            });
        }

        const emailContent = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h1 style="color: #4a6baf;">Booking Confirmed!</h1>
                <p>Hello ${name},</p>
                <p>Your booking has been confirmed. Here are the details:</p>
                
                <div style="background-color: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0;">
                    <h3>Booking Details:</h3>
                    <p><strong>Venue:</strong> ${bookingDetails.venueName || 'N/A'}</p>
                    <p><strong>Date:</strong> ${bookingDetails.date || 'N/A'}</p>
                    <p><strong>Time:</strong> ${bookingDetails.time || 'N/A'}</p>
                    <p><strong>Guests:</strong> ${bookingDetails.guests || 'N/A'}</p>
                    <p><strong>Booking ID:</strong> ${bookingDetails.bookingId || 'N/A'}</p>
                </div>
                
                <p>If you have any questions, please contact our support team.</p>
                
                <div style="margin: 30px 0;">
                    <a href="${process.env.FRONTEND_URL || 'http://localhost:3000'}/bookings" 
                       style="background-color: #4a6baf; color: white; padding: 10px 20px; 
                              text-decoration: none; border-radius: 5px; display: inline-block;">
                        View My Bookings
                    </a>
                </div>
                
                <p>Best regards,<br>The Venue Booking Team</p>
            </div>
        `;

        await sendEmail(email, name, 'Your Booking Confirmation', emailContent);

        logger.info(`Booking confirmation sent to ${email}`, { bookingId: bookingDetails.bookingId });

        res.status(200).json({
            success: true,
            message: 'Booking confirmation email sent'
        });

    } catch (error) {
        logger.error('Error sending booking confirmation:', {
            error: error.message,
            email: req.body.email,
            bookingId: req.body.bookingDetails?.bookingId
        });

        res.status(500).json({
            success: false,
            message: 'Failed to send booking confirmation',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};
