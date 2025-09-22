const mongoose = require('mongoose');

const ProductSchema = new mongoose.Schema({
  sku: { 
    type: String, 
    unique: true, 
    required: true, 
    index: true,
    uppercase: true,
    trim: true
  },
  name: { 
    type: String, 
    required: true,
    trim: true
  },
  default_purchase_price: { 
    type: Number, 
    default: 0,
    min: 0
  },
  default_sale_price: { 
    type: Number, 
    default: 0,
    min: 0
  },
  tax_rate: { 
    type: Number, 
    default: 0,
    min: 0,
    max: 100
  },
  unit: { 
    type: String, 
    default: 'piece',
    enum: ['piece', 'liter', 'kg', 'meter', 'box', 'set']
  },
  description: {
    type: String,
    trim: true
  },
  category: {
    type: String,
    default: 'General'
  },
  barcode: {
    type: String,
    sparse: true,
    index: true
  },
  // Supplier information
  supplier_name: String,
  supplier_code: String,
  
  // Cached/derived values for performance
  qty_on_hand: { 
    type: Number, 
    default: 0,
    min: 0
  },
  avg_cost: { 
    type: Number, 
    default: 0,
    min: 0
  },
  
  // Reorder levels
  min_stock_level: {
    type: Number,
    default: 0,
    min: 0
  },
  max_stock_level: {
    type: Number,
    default: 100
  },
  
  // Status
  is_active: {
    type: Boolean,
    default: true
  }
}, { 
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Virtual for low stock check
ProductSchema.virtual('is_low_stock').get(function() {
  return this.qty_on_hand <= this.min_stock_level;
});


module.exports = mongoose.model('Product', ProductSchema);