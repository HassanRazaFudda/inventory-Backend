const express = require('express');
const { body } = require('express-validator');
const {
  getDocuments,
  getDocument,
  createDocument,
  postDocument,
  updateDocument,
  voidDocument
} = require('../controllers/documentController');

const router = express.Router();

// Validation middleware
const documentValidation = [
  body('type')
    .isIn(['purchase', 'sale', 'adjustment', 'sale_return', 'purchase_return'])
    .withMessage('Invalid document type'),
  
  body('lines')
    .isArray({ min: 1 })
    .withMessage('Document must have at least one line item'),
  
  body('lines.*.product_id')
    .notEmpty()
    .withMessage('Product ID is required for each line')
    .isMongoId()
    .withMessage('Invalid product ID'),
  
  body('lines.*.quantity')
    .isFloat({ gt: 0 })
    .withMessage('Quantity must be greater than 0'),
  
  body('lines.*.unit_cost')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Unit cost must be a positive number'),
  
  body('lines.*.unit_price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Unit price must be a positive number'),
  
  body('lines.*.discount.type')
    .optional()
    .isIn(['flat', 'percent'])
    .withMessage('Discount type must be flat or percent'),
  
  body('lines.*.discount.value')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Discount value must be a positive number'),
  
  body('lines.*.tax_rate')
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage('Tax rate must be between 0 and 100'),
  
  body('party_name')
    .optional()
    .isLength({ max: 200 })
    .withMessage('Party name must be less than 200 characters'),
  
  body('reference_no')
    .optional()
    .isLength({ max: 50 })
    .withMessage('Reference number must be less than 50 characters'),
  
  body('notes')
    .optional()
    .isLength({ max: 1000 })
    .withMessage('Notes must be less than 1000 characters'),
  
  body('date')
    .optional()
    .isISO8601()
    .withMessage('Invalid date format')
];

const voidValidation = [
  body('reason')
    .optional()
    .isLength({ max: 500 })
    .withMessage('Void reason must be less than 500 characters')
];

// Routes
router.get('/', getDocuments);
router.get('/:id', getDocument);
router.post('/', documentValidation, createDocument);
router.post('/:id/post', postDocument);
router.put('/:id', documentValidation, updateDocument);
router.post('/:id/void', voidValidation, voidDocument);

module.exports = router;