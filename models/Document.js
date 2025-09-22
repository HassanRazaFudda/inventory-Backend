const mongoose = require('mongoose');

// FIFO cost layer schema for tracking which lots were consumed
const CostLayerSchema = new mongoose.Schema({
  lot_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'InventoryLot',
    required: true
  },
  qty: { 
    type: Number, 
    required: true,
    min: 0
  },
  cost_per_unit: { 
    type: Number, 
    required: true,
    min: 0
  }
}, { _id: false });

// Document line items
const LineSchema = new mongoose.Schema({
  product_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Product', 
    required: true 
  },
  sku: { 
    type: String, 
    required: true 
  },
  product_name: { 
    type: String, 
    required: true 
  },
  quantity: { 
    type: Number, 
    required: true,
    min: 0.001
  },
  unit: {
    type: String,
    default: 'piece'
  },
  
  // Purchase/inflow fields
  unit_cost: { 
    type: Number, 
    default: null,
    min: 0
  },
  
  // Sale/outflow fields
  unit_price: { 
    type: Number, 
    default: null,
    min: 0
  },
  
  // Discount on this line
  discount: {
    type: {
      type: String,
      enum: ['flat', 'percent'],
      default: undefined
    },
    value: { 
      type: Number, 
      default: undefined,
      min: 0
    }
  },
  
  tax_rate: { 
    type: Number, 
    default: null,
    min: 0,
    max: 100
  },

  // Computed fields (filled on document posting)
  line_subtotal: {
    type: Number,
    default: 0
  },
  line_discount_amount: {
    type: Number,
    default: 0
  },
  line_tax_amount: {
    type: Number,
    default: 0
  },
  line_total: {
    type: Number,
    default: 0
  },
  
  // FIFO COGS fields (for sales/negative adjustments)
  cogs_per_unit: { 
    type: Number, 
    default: null,
    min: 0
  },
  cogs_total: { 
    type: Number, 
    default: null,
    min: 0
  },
  cost_layers: { 
    type: [CostLayerSchema], 
    default: undefined
  }
}, { _id: false });

const DocumentSchema = new mongoose.Schema({
  type: { 
    type: String, 
    enum: ['purchase', 'sale', 'adjustment', 'sale_return', 'purchase_return'], 
    required: true, 
    index: true 
  },
  doc_no: { 
    type: String, 
    required: true, 
    unique: true,
    uppercase: true,
    trim: true
  },
  date: { 
    type: Date, 
    required: true, 
    index: true,
    default: Date.now
  },
  status: { 
    type: String, 
    enum: ['draft', 'posted', 'void'], 
    default: 'draft', 
    index: true 
  },

  // Party information
  party_type: {
    type: String,
    enum: ['supplier', 'customer', 'internal'],
    default: 'internal'
  },
  party_id: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  party_name: {
    type: String,
    trim: true
  },
  
  // Reference numbers
  reference_no: {
    type: String,
    trim: true
  },
  invoice_no: {
    type: String,
    trim: true
  },

  // Document lines
  lines: { 
    type: [LineSchema], 
    default: [],
    validate: {
      validator: function(lines) {
        return lines && lines.length > 0;
      },
      message: 'Document must have at least one line item'
    }
  },

  // Document totals
  totals: {
    subtotal: { 
      type: Number, 
      default: 0,
      min: 0
    },
    tax: { 
      type: Number, 
      default: 0,
      min: 0
    },
    discount: { 
      type: Number, 
      default: 0,
      min: 0
    },
    grand_total: { 
      type: Number, 
      default: 0,
      min: 0
    }
  },
  
  // Notes and metadata
  notes: {
    type: String,
    trim: true
  },
  posted_at: {
    type: Date,
    default: null
  },
  posted_by: {
    type: String,
    default: 'System'
  }
}, { 
  timestamps: true,
  toJSON: { virtuals: true }
});


// Virtual for profit calculation (sales only)
DocumentSchema.virtual('profit').get(function() {
  if (this.type !== 'sale' || this.status !== 'posted') return null;
  
  let totalCogs = 0;
  this.lines.forEach(line => {
    if (line.cogs_total) totalCogs += line.cogs_total;
  });
  
  return this.totals.grand_total - totalCogs;
});

module.exports = mongoose.model('Document', DocumentSchema);