const mongoose = require('mongoose');

const activitySchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['sale', 'purchase', 'product_added', 'product_updated', 'stock_adjustment', 'low_stock_alert', 'document_posted', 'document_voided'],
    required: true
  },
  title: {
    type: String,
    required: true
  },
  description: {
    type: String,
    required: true
  },
  amount: {
    type: Number,
    default: null
  },
  reference_id: {
    type: String, // Document ID, Product ID, etc.
    default: null
  },
  reference_no: {
    type: String, // Document number, SKU, etc.
    default: null
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  user_id: {
    type: String,
    default: 'system'
  },
  timestamp: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});


module.exports = mongoose.model('Activity', activitySchema);