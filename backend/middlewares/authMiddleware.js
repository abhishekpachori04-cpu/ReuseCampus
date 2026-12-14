import jwt from 'jsonwebtoken';
import User from '../models/User.js';

/**
 * Protect routes - Verifies JWT in Authorization header
 */
export const protect = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (
    !authHeader ||
    typeof authHeader !== 'string' ||
    !authHeader.startsWith('Bearer ')
  ) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized, missing bearer token',
    });
  }

  const parts = authHeader.trim().split(/\s+/);
  const token = parts.length === 2 ? parts[1].trim() : '';

  if (!token || token === 'null' || token === 'undefined') {
    return res.status(401).json({
      success: false,
      message: 'Not authorized, missing bearer token',
    });
  }

  // Step A: Verify JWT signature & expiration independently from DB lookup
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    console.error('[Auth JWT Error]', error?.name || 'TokenError');
    return res.status(401).json({
      success: false,
      message: 'Not authorized, token validation failed',
    });
  }

  if (!decoded || !decoded.id) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized, token validation failed',
    });
  }

  // Step B: Look up user in DB, isolating transient DB failures (503) from invalid IDs (401)
  let user;
  try {
    user = await User.findById(decoded.id).select(
      '-passwordHash -resetOtpHash -resetOtpExpires -resetOtpAttempts -lastOtpSentAt'
    );
  } catch (error) {
    if (error?.name === 'CastError') {
      return res.status(401).json({
        success: false,
        message: 'Not authorized, token validation failed',
      });
    }

    console.error('[Auth DB Error]', error?.message || error);
    return res.status(503).json({
      success: false,
      message: 'Service temporarily unavailable. Please try again shortly.',
    });
  }

  if (!user) {
    return res.status(401).json({
      success: false,
      message: 'User no longer exists',
    });
  }

  req.user = user;
  return next();
};
