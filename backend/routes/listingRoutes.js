import express from 'express';
import {
  getListings,
  getListingById,
  createListing,
  updateListing,
  deleteListing,
  markAsSold,
  markListingAsSold,
  updateListingStatus,
  getMyListings,
} from '../controllers/listingController.js';
import { getSavedItems } from '../controllers/userController.js';
import { protect } from '../middlewares/authMiddleware.js';
import { uploadSingleImage } from '../middlewares/uploadMiddleware.js';

const router = express.Router();

// ============================================================================
// 1. STATIC / SPECIFIC GET ROUTES (MUST BE REGISTERED BEFORE DYNAMIC /:id)
// ============================================================================

// PUBLIC: Fetch all listings with search, filter, and pagination
router.get('/', getListings);

// Protected: User's own listings (supporting /my, /my-listings, /user, /user/my-listings)
router.get('/my', protect, getMyListings);
router.get('/my-listings', protect, getMyListings);
router.get('/user', protect, getMyListings);
router.get('/user/my-listings', protect, getMyListings);
router.get('/user/listings', protect, getMyListings);

// Protected: Saved / Wishlist items on listings router
router.get('/saved', protect, getSavedItems);
router.get('/wishlist', protect, getSavedItems);

// ============================================================================
// 2. DYNAMIC PARAMETER GET ROUTE (MUST BE REGISTERED AFTER ALL STATIC GET ROUTES)
// ============================================================================

// PUBLIC: Fetch single listing details by MongoDB ObjectId
router.get('/:id', getListingById);

// ============================================================================
// 3. MUTATION ROUTES (PROTECTED)
// ============================================================================

// Protected: Create, Update, Delete
router.post('/', protect, uploadSingleImage('image'), createListing);
router.put('/:id', protect, uploadSingleImage('image'), updateListing);
router.delete('/:id', protect, deleteListing);

// Protected: Stage 2 Mark as Sold & Status toggling (supporting both PATCH and PUT)
router.patch('/:id/sell', protect, markAsSold);
router.put('/:id/sell', protect, markAsSold);
router.patch('/:id/sold', protect, markAsSold);
router.put('/:id/sold', protect, markAsSold);
router.patch('/:id/status', protect, updateListingStatus);
router.put('/:id/status', protect, updateListingStatus);

export default router;
