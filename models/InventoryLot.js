const mongoose = require('mongoose');

const InventoryLotSchema = new mongoose.Schema({
  // Product reference
  product_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Product', 
    required: true, 
    index: true 
  },
  
  // When this lot was received (FIFO ordering)
  received_at: { 
    type: Date, 
    required: true, 
    index: true,
    default: Date.now
  },
  
  // Original quantity received
  qty_received: { 
    type: Number, 
    required: true,
    min: 0.001
  },
  
  // Current remaining quantity (decreases as consumed)
  qty_remaining: { 
    type: Number, 
    required: true, 
    index: true,
    min: 0
  },
  
  // Cost per unit for this lot
  cost_per_unit: { 
    type: Number, 
    required: true,
    min: 0
  },
  
  // Source document that created this lot
  source_document_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Document', 
    required: true 
  },
  
  // Line index in source document
  source_line_index: { 
    type: Number, 
    required: true,
    min: 0
  },
  
  // Source document metadata for easier querying
  source_document_type: {
    type: String,
    enum: ['purchase', 'adjustment', 'sale_return', 'purchase_return'],
    required: true
  },
  
  source_document_no: {
    type: String,
    required: true
  },
  
  // Additional lot metadata
  batch_no: {
    type: String,
    trim: true
  },
  
  expiry_date: {
    type: Date,
    default: null
  },
  
  supplier_lot_no: {
    type: String,
    trim: true
  },
  
  // Status
  is_active: {
    type: Boolean,
    default: true
  },
  
  notes: {
    type: String,
    trim: true
  }
}, { 
  timestamps: true,
  toJSON: { virtuals: true }
});

// Compound indexes for FIFO queries
InventoryLotSchema.index({ 
  product_id: 1, 
  qty_remaining: 1, 
  received_at: 1, 
  _id: 1 
}); // Main FIFO query


// Virtual for consumed quantity
InventoryLotSchema.virtual('qty_consumed').get(function() {
  return this.qty_received - this.qty_remaining;
});

// Virtual for lot value
InventoryLotSchema.virtual('remaining_value').get(function() {
  return this.qty_remaining * this.cost_per_unit;
});

// Virtual for expiry status
InventoryLotSchema.virtual('is_expired').get(function() {
  if (!this.expiry_date) return false;
  return this.expiry_date < new Date();
});

// Static method to get available lots for FIFO consumption
InventoryLotSchema.statics.getAvailableLotsForProduct = async function(productId, session = null) {
  const query = this.find({
    product_id: productId,
    qty_remaining: { $gt: 0 },
    is_active: true
  }).sort({ 
    received_at: 1, 
    _id: 1 
  });
  
  if (session) {
    query.session(session);
  }
  
  return await query.exec();
};

// Static method to get lot summary for a product
InventoryLotSchema.statics.getLotSummary = async function(productId) {
  return await this.aggregate([
    {
      $match: {
        product_id: mongoose.Types.ObjectId(productId),
        qty_remaining: { $gt: 0 },
        is_active: true
      }
    },
    {
      $group: {
        _id: null,
        total_lots: { $sum: 1 },
        total_qty: { $sum: '$qty_remaining' },
        total_value: { $sum: { $multiply: ['$qty_remaining', '$cost_per_unit'] } },
        avg_cost: { $avg: '$cost_per_unit' },
        oldest_lot: { $min: '$received_at' },
        newest_lot: { $max: '$received_at' }
      }
    }
  ]);
};

module.exports = mongoose.model('InventoryLot', InventoryLotSchema);