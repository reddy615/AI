const express = require('express');
const router = express.Router();
const multer = require('multer');
const validateRequest = require('../middleware/validate');
const auth = require('../middleware/auth');
const { body } = require('express-validator');
const {
  uploadResume,
  getProfile,
  updateProfile,
  getAssessmentAccess,
  updatePreferences,
  deleteResume,
} = require('../controllers/profileController');

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: function (req, file, cb) {
    const allowed = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error('Only PDF or Word document resumes are allowed'));
    }
    cb(null, true);
  },
});

router.get('/', auth, getProfile);
router.patch(
  '/',
  auth,
  body('name').isString().withMessage('Name must be text').trim().notEmpty().withMessage('Name is required').isLength({ max: 80 }).withMessage('Name must be 80 characters or fewer'),
  validateRequest,
  updateProfile,
);
router.get('/assessment-access', auth, getAssessmentAccess);
router.put('/preferences', auth, updatePreferences);
router.post('/resume', auth, upload.single('resume'), uploadResume);
router.delete('/resume', auth, deleteResume);
router.get('/resume/file', auth, require('../controllers/profileController').serveResumeFile);

module.exports = router;
