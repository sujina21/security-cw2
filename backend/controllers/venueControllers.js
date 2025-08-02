const Venue = require('../models/venueModels');
const Category = require('../models/adminModels');
const { validationResult } = require('express-validator');
const path = require('path');
const fs = require('fs');

// Helper function to handle file uploads
const handleFileUpload = (file, venueId) => {
  if (!file) return null;
  
  const uploadDir = path.join(__dirname, '../public/uploads/venues', venueId);
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const fileName = `${Date.now()}-${file.originalname}`;
  const filePath = path.join(uploadDir, fileName);
  
  fs.renameSync(file.path, filePath);
  
  return `/uploads/venues/${venueId}/${fileName}`;
};

// @desc    Create a new venue
// @route   POST /api/venues
// @access  Private/Admin
exports.createVenue = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { 
      name, 
      category, 
      description, 
      price, 
      capacity, 
      location, 
      address,
      amenities
    } = req.body;

    // Check if category exists
    const categoryExists = await Category.findById(category);
    if (!categoryExists) {
      return res.status(404).json({ message: 'Category not found' });
    }

    // Create venue
    const venue = new Venue({
      name,
      category,
      description,
      price: Number(price),
      capacity: Number(capacity),
      location,
      address: JSON.parse(address),
      amenities: JSON.parse(amenities || '[]'),
      createdBy: req.user.id
    });

    // Handle photo uploads
    if (req.files && req.files.length > 0) {
      const savedVenue = await venue.save();
      const photoPaths = [];
      
      for (const file of req.files) {
        const photoPath = handleFileUpload(file, savedVenue._id);
        if (photoPath) {
          photoPaths.push(photoPath);
        }
      }
      
      savedVenue.photos = photoPaths;
      await savedVenue.save();
      
      return res.status(201).json({
        success: true,
        data: savedVenue
      });
    }

    const savedVenue = await venue.save();
    
    res.status(201).json({
      success: true,
      data: savedVenue
    });

  } catch (error) {
    console.error('Error creating venue:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message
    });
  }
};

// @desc    Get all venues
// @route   GET /api/venues
// @access  Public
exports.getVenues = async (req, res) => {
  try {
    const { category, search, page = 1, limit = 10 } = req.query;
    const query = {};
    
    if (category) {
      query.category = category;
    }
    
    if (search) {
      query.$text = { $search: search };
    }
    
    const options = {
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      populate: [
        { path: 'category', select: 'name' },
        { path: 'createdBy', select: 'firstName lastName email' }
      ],
      sort: { createdAt: -1 }
    };
    
    const venues = await Venue.paginate(query, options);
    
    res.status(200).json({
      success: true,
      ...venues
    });
    
  } catch (error) {
    console.error('Error getting venues:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message
    });
  }
};

// @desc    Get single venue
// @route   GET /api/venues/:id
// @access  Public
exports.getVenueById = async (req, res) => {
  try {
    const venue = await Venue.findById(req.params.id)
      .populate('category', 'name')
      .populate('createdBy', 'firstName lastName email');
      
    if (!venue) {
      return res.status(404).json({
        success: false,
        message: 'Venue not found'
      });
    }
    
    res.status(200).json({
      success: true,
      data: venue
    });
    
  } catch (error) {
    console.error('Error getting venue:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message
    });
  }
};

// @desc    Update venue
// @route   PUT /api/venues/:id
// @access  Private/Admin
exports.updateVenue = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    
    const {
      name,
      category,
      description,
      price,
      capacity,
      location,
      address,
      amenities,
      photosToDelete
    } = req.body;
    
    // Check if venue exists
    let venue = await Venue.findById(req.params.id);
    if (!venue) {
      return res.status(404).json({
        success: false,
        message: 'Venue not found'
      });
    }
    
    // Check if category exists if it's being updated
    if (category) {
      const categoryExists = await Category.findById(category);
      if (!categoryExists) {
        return res.status(404).json({ message: 'Category not found' });
      }
    }
    
    // Update venue fields
    venue.name = name || venue.name;
    venue.category = category || venue.category;
    venue.description = description || venue.description;
    venue.price = price ? Number(price) : venue.price;
    venue.capacity = capacity ? Number(capacity) : venue.capacity;
    venue.location = location || venue.location;
    
    if (address) {
      venue.address = JSON.parse(address);
    }
    
    if (amenities) {
      venue.amenities = JSON.parse(amenities);
    }
    
    // Handle photo deletions
    if (photosToDelete) {
      const photosToDeleteArray = JSON.parse(photosToDelete);
      
      // Remove files from the server
      photosToDeleteArray.forEach(photoPath => {
        const fullPath = path.join(__dirname, '../public', photoPath);
        if (fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
        }
      });
      
      // Remove from venue photos
      venue.photos = venue.photos.filter(photo => !photosToDeleteArray.includes(photo));
    }
    
    // Handle new photo uploads
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        const photoPath = handleFileUpload(file, venue._id);
        if (photoPath) {
          venue.photos.push(photoPath);
        }
      }
    }
    
    venue.updatedBy = req.user.id;
    const updatedVenue = await venue.save();
    
    res.status(200).json({
      success: true,
      data: updatedVenue
    });
    
  } catch (error) {
    console.error('Error updating venue:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message
    });
  }
};

// @desc    Delete venue
// @route   DELETE /api/venues/:id
// @access  Private/Admin
exports.deleteVenue = async (req, res) => {
  try {
    const venue = await Venue.findById(req.params.id);
    
    if (!venue) {
      return res.status(404).json({
        success: false,
        message: 'Venue not found'
      });
    }
    
    // Delete photos from server
    if (venue.photos && venue.photos.length > 0) {
      const uploadDir = path.join(__dirname, '../public/uploads/venues', venue._id.toString());
      if (fs.existsSync(uploadDir)) {
        fs.rmSync(uploadDir, { recursive: true, force: true });
      }
    }
    
    await venue.remove();
    
    res.status(200).json({
      success: true,
      data: {}
    });
    
  } catch (error) {
    console.error('Error deleting venue:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message
    });
  }
};

// @desc    Get venues by category
// @route   GET /api/venues/category/:categoryId
// @access  Public
exports.getVenuesByCategory = async (req, res) => {
  try {
    const { categoryId } = req.params;
    const { page = 1, limit = 10 } = req.query;
    
    const options = {
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      populate: [
        { path: 'category', select: 'name' },
        { path: 'createdBy', select: 'firstName lastName email' }
      ],
      sort: { createdAt: -1 }
    };
    
    const venues = await Venue.paginate(
      { category: categoryId, isActive: true },
      options
    );
    
    res.status(200).json({
      success: true,
      ...venues
    });
    
  } catch (error) {
    console.error('Error getting venues by category:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message
    });
  }
};
