const Product = require('../models/Product');
const { createActivity } = require('../routes/activities');
const InventoryLedger = require('../models/InventoryLedger');
const { validationResult } = require('express-validator');
const mongoose = require('mongoose');

// Get all products with optional filters
const getProducts = async (req, res) => {
  try {
    const { 
      search, 
      category, 
      low_stock, 
      active_only = 'true',
      page = 1, 
      limit = 100,
      sort_by = 'sku',
      sort_order = 'asc'
    } = req.query;

    // Build query
    const query = {};
    
    if (active_only === 'true') {
      query.is_active = true;
    }
    
    if (category) {
      query.category = category;
    }
    
    if (search) {
      query.$or = [
        { sku: { $regex: search, $options: 'i' } },
        { name: { $regex: search, $options: 'i' } },
        { barcode: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (low_stock === 'true') {
      query.$expr = { $lte: ['$qty_on_hand', '$min_stock_level'] };
    }

    // Build sort object
    const sortObj = {};
    sortObj[sort_by] = sort_order === 'desc' ? -1 : 1;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    
    const products = await Product.find(query)
      .sort(sortObj)
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await Product.countDocuments(query);
    
    res.json({
      success: true,
      data: products,
      pagination: {
        current_page: parseInt(page),
        per_page: parseInt(limit),
        total_records: total,
        total_pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error fetching products:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching products',
      error: error.message
    });
  }
};

// Get single product by ID or SKU
const getProduct = async (req, res) => {
  try {
    const { id } = req.params;
    
    let product;
    if (mongoose.Types.ObjectId.isValid(id)) {
      product = await Product.findById(id);
    } else {
      product = await Product.findOne({ sku: id.toUpperCase() });
    }
    
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }
    
    // Get recent inventory movements
    const recentMovements = await InventoryLedger.find({ product_id: product._id })
      .sort({ ts: -1 })
      .limit(10)
      .populate('document_id', 'doc_no type')
      .lean();
    
    res.json({
      success: true,
      data: {
        ...product.toObject(),
        recent_movements: recentMovements
      }
    });
  } catch (error) {
    console.error('Error fetching product:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching product',
      error: error.message
    });
  }
};

// Create new product
const createProduct = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation error',
        errors: errors.array()
      });
    }

    const productData = {
      ...req.body,
      sku: req.body.sku.toUpperCase()
    };

    const product = new Product(productData);
    await product.save();
    
    // Create activity log for product creation
    try {
      const { createActivity } = require('../routes/activities');
      await createActivity(
        'product_added',
        'New Product Added',
        `Added "${product.name}" (${product.sku}) to inventory`,
        {
          reference_id: product._id.toString(),
          reference_no: product.sku,
          amount: product.default_sale_price,
          metadata: {
            initial_stock: product.qty_on_hand,
            sale_price: product.default_sale_price,
            cost_price: product.default_purchase_price
          }
        }
      );
    } catch (activityError) {
      console.warn('Failed to create activity log:', activityError.message);
    }
    
    res.status(201).json({
      success: true,
      message: 'Product created successfully',
      data: product
    });
  } catch (error) {
    console.error('Error creating product:', error);
    
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Product SKU already exists'
      });
    }
    
    res.status(500).json({
      success: false,
      message: 'Error creating product',
      error: error.message
    });
  }
};

// Update product
const updateProduct = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation error',
        errors: errors.array()
      });
    }

    const { id } = req.params;
    const updateData = { ...req.body };
    
    // Don't allow direct updates to calculated fields
    delete updateData.qty_on_hand;
    delete updateData.avg_cost;
    
    if (updateData.sku) {
      updateData.sku = updateData.sku.toUpperCase();
    }

    const product = await Product.findByIdAndUpdate(
      id, 
      updateData, 
      { new: true, runValidators: true }
    );
    
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Product updated successfully',
      data: product
    });
  } catch (error) {
    console.error('Error updating product:', error);
    
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Product SKU already exists'
      });
    }
    
    res.status(500).json({
      success: false,
      message: 'Error updating product',
      error: error.message
    });
  }
};

// Soft delete product
const deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;
    
    const product = await Product.findByIdAndUpdate(
      id,
      { is_active: false },
      { new: true }
    );
    
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Product deactivated successfully',
      data: product
    });
  } catch (error) {
    console.error('Error deleting product:', error);
    res.status(500).json({
      success: false,
      message: 'Error deleting product',
      error: error.message
    });
  }
};

// Get low stock products
const getLowStockProducts = async (req, res) => {
  try {
    const { limit = 50 } = req.query;
    
    const products = await Product.find({
      is_active: true,
      $expr: { $lte: ['$qty_on_hand', '$min_stock_level'] }
    })
    .sort({ qty_on_hand: 1 })
    .limit(parseInt(limit))
    .lean();
    
    res.json({
      success: true,
      data: products
    });
  } catch (error) {
    console.error('Error fetching low stock products:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching low stock products',
      error: error.message
    });
  }
};

// Search products by SKU/name/barcode
const searchProducts = async (req, res) => {
  try {
    const { q: query, limit = 10 } = req.query;
    
    if (!query || query.trim().length === 0) {
      return res.json({
        success: true,
        data: []
      });
    }
    
    const products = await Product.find({
      is_active: true,
      $or: [
        { sku: { $regex: query.trim(), $options: 'i' } },
        { name: { $regex: query.trim(), $options: 'i' } },
        { barcode: { $regex: query.trim(), $options: 'i' } }
      ]
    })
    .sort({ sku: 1 })
    .limit(parseInt(limit))
    .select('_id sku name default_sale_price qty_on_hand unit')
    .lean();
    
    res.json({
      success: true,
      data: products
    });
  } catch (error) {
    console.error('Error searching products:', error);
    res.status(500).json({
      success: false,
      message: 'Error searching products',
      error: error.message
    });
  }
};

// Get product categories
const getCategories = async (req, res) => {
  try {
    const categories = await Product.distinct('category', { is_active: true });
    
    res.json({
      success: true,
      data: categories.filter(cat => cat && cat.trim())
    });
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching categories',
      error: error.message
    });
  }
};

module.exports = {
  getProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  getLowStockProducts,
  searchProducts,
  getCategories
};