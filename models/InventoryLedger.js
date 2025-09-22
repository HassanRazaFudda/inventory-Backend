const mongoose = require('mongoose');

const InventoryLedgerSchema = new mongoose.Schema({
  // Timestamp for the movement
  ts: { 
    type: Date, 
    required: true, 
    index: true,
    default: Date.now
  },
  
  // Product reference
  product_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Product', 
    required: true, 
    index: true 
  },
  
  // Movement direction: +1 = inflow (purchase, positive adj), -1 = outflow (sale, negative adj)
  direction: { 
    type: Number, 
    enum: [1, -1], 
    required: true,
    index: true
  },
  
  // Quantity moved (always positive number)
  quantity: { 
    type: Number, 
    required: true,
    min: 0.001
  },
  
  // Cost per unit (for inflows - purchases, positive adjustments)
  unit_cost: { 
    type: Number, 
    default: null,
    min: 0
  },
  
  // Price per unit (for outflows - sales, optional for analytics)
  unit_price: { 
    type: Number, 
    default: null,
    min: 0
  },
  
  // Source document reference
  document_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Document', 
    required: true, 
    index: true 
  },
  
  // Line index in the source document
  line_index: { 
    type: Number, 
    required: true,
    min: 0
  },
  
  // Additional metadata
  document_type: {
    type: String,
    enum: ['purchase', 'sale', 'adjustment', 'sale_return', 'purchase_return'],
    required: true
  },
  
  document_no: {
    type: String,
    required: true
  },
  
  // Running balance (optional - can be computed)
  running_balance: {
    type: Number,
    default: null
  },
  
  // Notes for this specific movement
  notes: {
    type: String,
    trim: true
  }
}, { 
  timestamps: true 
});

// Compound indexes for efficient queries
InventoryLedgerSchema.index({ product_id: 1, ts: -1 }); // Product history
InventoryLedgerSchema.index({ document_id: 1, line_index: 1 }); // Document line lookup
InventoryLedgerSchema.index({ ts: -1, direction: 1 }); // Time-based reports
InventoryLedgerSchema.index({ product_id: 1, direction: 1, ts: 1 }); // Stock valuation queries

// Static method to get current stock for a product
InventoryLedgerSchema.statics.getCurrentStock = async function(productId) {
  const result = await this.aggregate([
    { $match: { product_id: mongoose.Types.ObjectId(productId) } },
    { 
      $group: {
        _id: null,
        total: { 
          $sum: { 
            $multiply: ['$direction', '$quantity'] 
          }
        }
      }
    }
  ]);
  
  return result.length > 0 ? Math.max(0, result[0].total) : 0;
};

// Static method for stock valuation report
InventoryLedgerSchema.statics.getStockValuation = async function(asOfDate = new Date()) {
  return await this.aggregate([
    { 
      $match: { 
        ts: { $lte: asOfDate }
      }
    },
    {
      $group: {
        _id: '$product_id',
        total_qty: { 
          $sum: { 
            $multiply: ['$direction', '$quantity']
          }
        },
        total_value: {
          $sum: {
            $cond: [
              { $eq: ['$direction', 1] },
              { $multiply: ['$quantity', { $ifNull: ['$unit_cost', 0] }] },
              0
            ]
          }
        },
        total_inflow: {
          $sum: {
            $cond: [
              { $eq: ['$direction', 1] },
              '$quantity',
              0
            ]
          }
        }
      }
    },
    {
      $lookup: {
        from: 'products',
        localField: '_id',
        foreignField: '_id',
        as: 'product'
      }
    },
    {
      $unwind: '$product'
    },
    {
      $project: {
        sku: '$product.sku',
        name: '$product.name',
        qty_on_hand: { $max: [0, '$total_qty'] },
        avg_cost: {
          $cond: [
            { $gt: ['$total_inflow', 0] },
            { $divide: ['$total_value', '$total_inflow'] },
            0
          ]
        },
        total_value: 1
      }
    },
    {
      $sort: { sku: 1 }
    }
  ]);
};

module.exports = mongoose.model('InventoryLedger', InventoryLedgerSchema);