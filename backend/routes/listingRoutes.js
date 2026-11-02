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
import { protect } from '../middlewares/authMiddleware.js';
import { uploadSingleImage } from '../middlewares/uploadMiddleware.js';

const router = express.Router();

// PRD Section 24.2: Listings API Endpoints
// PUBLIC: Fetch all listings with search, filter, and pagination (no protect / authMiddleware)
router.get('/', getListings);

// PUBLIC: Fetch single listing details by ID (no protect / authMiddleware)
router.get('/:id', getListingById);

// Protected: User's own listings (supporting /my, /user, and /user/my-listings)
router.get('/my', protect, getMyListings);
router.get('/user', protect, getMyListings);
router.get('/user/my-listings', protect, getMyListings);

// Protected: Create, Update, Delete
router.post('/', protect, uploadSingleImage('image'), createListing);
router.put('/:id', protect, uploadSingleImage('image'), updateListing);
router.delete('/:id', protect, deleteListing);

// Stage 2: Mark as Sold & Status toggling (supporting both PATCH and PUT)
router.patch('/:id/sell', protect, markAsSold);
router.put('/:id/sell', protect, markAsSold);
router.patch('/:id/sold', protect, markAsSold);
router.put('/:id/sold', protect, markAsSold);
router.patch('/:id/status', protect, updateListingStatus);
router.put('/:id/status', protect, updateListingStatus);

export default router;
