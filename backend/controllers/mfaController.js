const User = require('../models/userModels');
const { 
    generateOTP, 
    verifyOTP, 
    sendOTPEmail, 
    generateBackupCodes, 
    verifyBackupCode, 
    removeBackupCode,
    checkOTPRateLimit 
} = require('../utils/mfa');
const { encryptUserData, decryptUserData } = require('../utils/encryption');
const { logSecurityEvent } = require('../logger');
const { logger } = require('../logger');

// Setup MFA for user
const setupMFA = async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await User.findById(userId);
        
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        if (user.mfaEnabled) {
            return res.status(400).json({
                success: false,
                message: 'MFA is already enabled for this account'
            });
        }

        // Decrypt user email for sending OTP
        const decryptedUser = decryptUserData(user.toObject());
        
        // Check rate limit
        const rateLimit = checkOTPRateLimit(decryptedUser.email);
        if (!rateLimit.allowed) {
            return res.status(429).json({
                success: false,
                message: `Too many OTP requests. Try again in ${Math.ceil(rateLimit.remainingTime / 60000)} minutes`
            });
        }

        // Generate OTP and backup codes
        const otpData = generateOTP();
        const backupCodes = generateBackupCodes(5);

        // Send OTP email
        await sendOTPEmail(decryptedUser.email, otpData.otp, decryptedUser.firstName);

        // Store MFA setup data temporarily (in production, use a more robust storage)
        user.mfaSecret = otpData.secret;
        user.backupCodes = backupCodes;
        user.mfaSetupDate = new Date();
        await user.save();

        logSecurityEvent('mfa_setup_initiated', {
            userId: user._id,
            email: decryptedUser.email
        });

        res.json({
            success: true,
            message: 'OTP sent to your email. Please verify to complete MFA setup.',
            backupCodes: backupCodes // In production, show only once and store securely
        });

    } catch (error) {
        logger.error('MFA setup error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to setup MFA'
        });
    }
};

// Verify OTP and complete MFA setup
const verifyMFASetup = async (req, res) => {
    try {
        const { otp } = req.body;
        const userId = req.user.id;
        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        if (!user.mfaSecret || !user.mfaSetupDate) {
            return res.status(400).json({
                success: false,
                message: 'MFA setup not initiated'
            });
        }

        // Verify OTP
        const verification = verifyOTP(otp, user.mfaSecret, user.mfaSetupDate.getTime());
        
        if (!verification.valid) {
            return res.status(400).json({
                success: false,
                message: verification.reason === 'OTP expired' ? 'OTP has expired. Please request a new one.' : 'Invalid OTP'
            });
        }

        // Enable MFA
        user.mfaEnabled = true;
        user.mfaVerified = true;
        await user.save();

        logSecurityEvent('mfa_setup_completed', {
            userId: user._id
        });

        res.json({
            success: true,
            message: 'MFA has been successfully enabled for your account'
        });

    } catch (error) {
        logger.error('MFA verification error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to verify MFA setup'
        });
    }
};

// Send OTP for login verification
const sendLoginOTP = async (req, res) => {
    try {
        const { email } = req.body;
        
        if (!email) {
            return res.status(400).json({
                success: false,
                message: 'Email is required'
            });
        }

        // Encrypt email for database query
        const encryptedEmail = encryptUserData({ email }).email;
        const user = await User.findOne({ email: encryptedEmail });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        if (!user.mfaEnabled) {
            return res.status(400).json({
                success: false,
                message: 'MFA is not enabled for this account'
            });
        }

        // Decrypt user data
        const decryptedUser = decryptUserData(user.toObject());

        // Check rate limit
        const rateLimit = checkOTPRateLimit(decryptedUser.email);
        if (!rateLimit.allowed) {
            return res.status(429).json({
                success: false,
                message: `Too many OTP requests. Try again in ${Math.ceil(rateLimit.remainingTime / 60000)} minutes`
            });
        }

        // Generate new OTP
        const otpData = generateOTP();
        
        // Send OTP email
        await sendOTPEmail(decryptedUser.email, otpData.otp, decryptedUser.firstName);

        // Store OTP data temporarily (in production, use a more robust storage)
        user.mfaSecret = otpData.secret;
        user.mfaSetupDate = new Date();
        await user.save();

        logSecurityEvent('login_otp_sent', {
            userId: user._id,
            email: decryptedUser.email
        });

        res.json({
            success: true,
            message: 'OTP sent to your email for login verification'
        });

    } catch (error) {
        logger.error('Send login OTP error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send OTP'
        });
    }
};

// Verify OTP for login
const verifyLoginOTP = async (req, res) => {
    try {
        const { email, otp } = req.body;
        
        if (!email || !otp) {
            return res.status(400).json({
                success: false,
                message: 'Email and OTP are required'
            });
        }

        // Encrypt email for database query
        const encryptedEmail = encryptUserData({ email }).email;
        const user = await User.findOne({ email: encryptedEmail });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        if (!user.mfaEnabled) {
            return res.status(400).json({
                success: false,
                message: 'MFA is not enabled for this account'
            });
        }

        // Verify OTP
        const verification = verifyOTP(otp, user.mfaSecret, user.mfaSetupDate.getTime());
        
        if (!verification.valid) {
            return res.status(400).json({
                success: false,
                message: verification.reason === 'OTP expired' ? 'OTP has expired. Please request a new one.' : 'Invalid OTP'
            });
        }

        // Update last login
        user.lastLogin = new Date();
        await user.save();

        logSecurityEvent('login_otp_verified', {
            userId: user._id,
            email: decryptUserData(user.toObject()).email
        });

        res.json({
            success: true,
            message: 'OTP verified successfully'
        });

    } catch (error) {
        logger.error('Verify login OTP error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to verify OTP'
        });
    }
};

// Verify backup code
const verifyBackupCodeHandler = async (req, res) => {
    try {
        const { email, backupCode } = req.body;
        
        if (!email || !backupCode) {
            return res.status(400).json({
                success: false,
                message: 'Email and backup code are required'
            });
        }

        // Encrypt email for database query
        const encryptedEmail = encryptUserData({ email }).email;
        const user = await User.findOne({ email: encryptedEmail });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        if (!user.mfaEnabled) {
            return res.status(400).json({
                success: false,
                message: 'MFA is not enabled for this account'
            });
        }

        // Verify backup code
        const isValid = verifyBackupCode(backupCode, user.backupCodes);
        
        if (!isValid) {
            return res.status(400).json({
                success: false,
                message: 'Invalid backup code'
            });
        }

        // Remove used backup code
        user.backupCodes = removeBackupCode(backupCode, user.backupCodes);
        user.lastLogin = new Date();
        await user.save();

        logSecurityEvent('backup_code_verified', {
            userId: user._id,
            email: decryptUserData(user.toObject()).email
        });

        res.json({
            success: true,
            message: 'Backup code verified successfully'
        });

    } catch (error) {
        logger.error('Verify backup code error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to verify backup code'
        });
    }
};

// Disable MFA
const disableMFA = async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        if (!user.mfaEnabled) {
            return res.status(400).json({
                success: false,
                message: 'MFA is not enabled for this account'
            });
        }

        // Disable MFA
        user.mfaEnabled = false;
        user.mfaVerified = false;
        user.mfaSecret = null;
        user.backupCodes = [];
        user.mfaSetupDate = null;
        await user.save();

        logSecurityEvent('mfa_disabled', {
            userId: user._id
        });

        res.json({
            success: true,
            message: 'MFA has been disabled for your account'
        });

    } catch (error) {
        logger.error('Disable MFA error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to disable MFA'
        });
    }
};

// Get MFA status
const getMFAStatus = async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        res.json({
            success: true,
            mfaEnabled: user.mfaEnabled,
            backupCodesRemaining: user.backupCodes ? user.backupCodes.length : 0
        });

    } catch (error) {
        logger.error('Get MFA status error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get MFA status'
        });
    }
};

module.exports = {
    setupMFA,
    verifyMFASetup,
    sendLoginOTP,
    verifyLoginOTP,
    verifyBackupCode: verifyBackupCodeHandler,
    disableMFA,
    getMFAStatus
}; 