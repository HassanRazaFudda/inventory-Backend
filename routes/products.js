const express = require('express');
const { body } = require('express-validator');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const { getFIFOValuation } = require('../utils/fifo');
const {
  getProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  getLowStockProducts,
  searchProducts,
  getCategories
} = require('../controllers/productController');

const router = express.Router();

// Validation middleware
const productValidation = [
  body('sku')
    .notEmpty()
    .withMessage('SKU is required')
    .isLength({ min: 1, max: 20 })
    .withMessage('SKU must be 1-20 characters')
    .matches(/^[A-Z0-9-_]+$/i)
    .withMessage('SKU can only contain letters, numbers, hyphens and underscores'),
  
  body('name')
    .notEmpty()
    .withMessage('Product name is required')
    .isLength({ min: 1, max: 200 })
    .withMessage('Product name must be 1-200 characters'),
  
  body('default_purchase_price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Purchase price must be a positive number'),
  
  body('default_sale_price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Sale price must be a positive number'),
  
  body('tax_rate')
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage('Tax rate must be between 0 and 100'),
  
  body('min_stock_level')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Minimum stock level must be a positive integer'),
  
  body('max_stock_level')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Maximum stock level must be a positive integer'),
  
  body('unit')
    .optional()
    .isIn(['piece', 'liter', 'kg', 'meter', 'box', 'set'])
    .withMessage('Invalid unit type'),
  
  body('category')
    .optional()
    .isLength({ max: 50 })
    .withMessage('Category must be less than 50 characters'),
  
  body('description')
    .optional()
    .isLength({ max: 500 })
    .withMessage('Description must be less than 500 characters')
];

// Routes
router.get('/', getProducts);
router.get('/search', searchProducts);
router.get('/low-stock', getLowStockProducts);
router.get('/categories', getCategories);

// FIFO inventory lots endpoint
router.get('/:id/lots', async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid product ID'
      });
    }

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }

    // Get FIFO valuation and lots
    const fifoData = await getFIFOValuation(id);
    
    res.json({
      success: true,
      data: {
        product_sku: product.sku,
        product_name: product.name,
        current_stock: product.qty_on_hand,
        avg_cost: product.avg_cost,
        fifo_valuation: fifoData
      }
    });
  } catch (error) {
    console.error('Error getting product lots:', error);
    res.status(500).json({
      success: false,
      message: 'Error retrieving product lots',
      error: error.message
    });
  }
});

router.get('/:id', getProduct);
router.post('/', productValidation, createProduct);
router.put('/:id', productValidation, updateProduct);
router.delete('/:id', deleteProduct);

module.exports = router;