const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const c = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');

const limiter = (limit, minutes) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.RATE_LIMIT_OFF === 'true' && process.env.NODE_ENV !== 'production',
    message: { error: 'Too many attempts. Wait a few minutes and try again.' },
  });

router.get('/csrf', c.csrf);
router.post('/register', limiter(10, 60), c.register);
router.post('/login', limiter(10, 15), c.login);
router.post('/logout', c.logout);
router.get('/me', requireAuth, c.me);
router.post('/forgot-password', limiter(5, 15), c.forgot);
router.post('/reset-password', limiter(10, 15), c.reset);
router.put('/profile', requireAuth, c.updateProfile);
router.put('/password', requireAuth, limiter(10, 15), c.changePassword);

module.exports = router;
