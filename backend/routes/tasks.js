const router = require('express').Router();
const c = require('../controllers/tasksController');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth); // every task route needs a logged-in user; every query is scoped to that user
router.get('/', c.list);
router.get('/stats', c.stats);
router.post('/', c.create);
router.put('/:id', c.update);
router.patch('/:id/status', c.setStatus);
router.delete('/:id', c.remove);

module.exports = router;
