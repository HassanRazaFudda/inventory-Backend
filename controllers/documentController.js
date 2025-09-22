const Document = require('../models/Document');
const Product = require('../models/Product');
const InventoryLedger = require('../models/InventoryLedger');
const InventoryLot = require('../models/InventoryLot');
const { consumeFIFO, createInventoryLot, checkInventoryAvailability } = require('../utils/fifo');
const { validationResult } = require('express-validator');
const mongoose = require('mongoose');

// Generate document number based on last document
const generateDocumentNumber = async (type) => {
  const prefix = {
    purchase: 'PUR',
    sale: 'SAL',
    adjustment: 'ADJ',
    sale_return: 'SRN',
    purchase_return: 'PRN'
  };

  const today = new Date();
  const year = today.getFullYear().toString().substr(-2);
  const month = String(today.getMonth() + 1).padStart(2, '0');
  
  // Find the last document of this type
  const lastDoc = await Document.findOne({ type })
    .sort({ createdAt: -1, doc_no: -1 });

  let sequence = 1;
  if (lastDoc && lastDoc.doc_no) {
    // Extract sequence number from last doc_no
    const parts = lastDoc.doc_no.split('-');
    if (parts.length >= 3) {
      const lastSequence = parseInt(parts[parts.length - 1]);
      if (!isNaN(lastSequence)) {
        sequence = lastSequence + 1;
      }
    }
  }

  return `${prefix[type]}-${year}${month}-${String(sequence).padStart(4, '0')}`;
};

// Process inventory for a document (helper function)
const processInventoryForDocument = async (document) => {
  const session = await mongoose.startSession();
  
  try {
    await session.withTransaction(async () => {
      // Process each line based on document type
      for (let i = 0; i < document.lines.length; i++) {
        const line = document.lines[i];
        const product = await Product.findById(line.product_id).session(session);
        
        if (!product) {
          throw new Error(`Product not found: ${line.product_id}`);
        }
        
        if (document.type === 'purchase' || (document.type === 'adjustment' && line.quantity > 0)) {
          // INFLOW - Create inventory lot and update product
          const unitCost = line.unit_cost || product.default_purchase_price || 0;
          
          // Create inventory lot
          await createInventoryLot({
            session,
            productId: product._id,
            qty: line.quantity,
            costPerUnit: unitCost,
            receivedAt: document.date,
            sourceDocumentId: document._id,
            sourceLineIndex: i,
            sourceDocumentType: document.type,
            sourceDocumentNo: document.doc_no
          });
          
          // Update product quantities and average cost
          const oldQty = product.qty_on_hand;
          const newQty = oldQty + line.quantity;
          const oldValue = oldQty * product.avg_cost;
          const newValue = oldValue + (line.quantity * unitCost);
          const newAvgCost = newQty > 0 ? newValue / newQty : 0;
          
          await Product.updateOne(
            { _id: product._id },
            {
              $inc: { qty_on_hand: line.quantity },
              $set: { avg_cost: newAvgCost }
            },
            { session }
          );
          
          // Create ledger entry
          await new InventoryLedger({
            ts: document.date,
            product_id: product._id,
            direction: 1, // Inflow
            quantity: line.quantity,
            unit_cost: unitCost,
            document_id: document._id,
            document_type: document.type,
            document_no: document.doc_no,
            line_index: i,
            running_balance: newQty
          }).save({ session });
          
        } else if (document.type === 'sale' || (document.type === 'adjustment' && line.quantity < 0)) {
          // OUTFLOW - Consume FIFO and update product
          const absQty = Math.abs(line.quantity);
          
          // Check inventory availability
          const available = await checkInventoryAvailability(product._id, session);
          if (available < absQty) {
            throw new Error(`Insufficient inventory for ${product.name}. Available: ${available}, Required: ${absQty}`);
          }
          
          // Consume FIFO
          const fifoResult = await consumeFIFO({
            session,
            productId: product._id,
            qty: absQty
          });
          
          // Calculate total COGS from FIFO result
          const totalCogs = fifoResult.cogsTotal;
          
          // Update product quantity
          await Product.updateOne(
            { _id: product._id },
            { $inc: { qty_on_hand: -absQty } },
            { session }
          );
          
          // Store cost breakdown in line for reporting
          line.cogs_per_unit = fifoResult.avgCostPerUnit;
          line.cogs_total = totalCogs;
          
          // Create ledger entry
          const newQty = product.qty_on_hand - absQty;
          await new InventoryLedger({
            ts: document.date,
            product_id: product._id,
            direction: -1, // Outflow
            quantity: absQty,
            unit_cost: totalCogs / absQty,
            document_id: document._id,
            document_type: document.type,
            document_no: document.doc_no,
            line_index: i,
            running_balance: newQty
          }).save({ session });
        }
      }
    });
  } finally {
    await session.endSession();
  }
};

// Get documents with filters
const getDocuments = async (req, res) => {
  try {
    const {
      type,
      status = 'all',
      date_from,
      date_to,
      party_name,
      page = 1,
      limit = 50,
      sort_by = 'date',
      sort_order = 'desc'
    } = req.query;

    const query = {};
    
    if (type) {
      query.type = type;
    }
    
    if (status !== 'all') {
      query.status = status;
    }
    
    if (date_from || date_to) {
      query.date = {};
      if (date_from) query.date.$gte = new Date(date_from);
      if (date_to) query.date.$lte = new Date(date_to);
    }
    
    if (party_name) {
      query.party_name = { $regex: party_name, $options: 'i' };
    }

    const sortObj = {};
    sortObj[sort_by] = sort_order === 'desc' ? -1 : 1;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    
    const documents = await Document.find(query)
      .sort(sortObj)
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    const total = await Document.countDocuments(query);
    
    res.json({
      success: true,
      data: documents,
      pagination: {
        current_page: parseInt(page),
        per_page: parseInt(limit),
        total_records: total,
        total_pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Error fetching documents:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching documents',
      error: error.message
    });
  }
};

// Get single document
const getDocument = async (req, res) => {
  try {
    const { id } = req.params;
    
    const document = await Document.findById(id)
      .populate('lines.product_id', 'sku name unit')
      .lean();
    
    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }
    
    res.json({
      success: true,
      data: document
    });
  } catch (error) {
    console.error('Error fetching document:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching document',
      error: error.message
    });
  }
};

// Create new document (draft)
const createDocument = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation error',
        errors: errors.array()
      });
    }

    const { type, lines, party_name, reference_no, notes, date, status = 'draft' } = req.body;
    
    // Generate document number
    const doc_no = await generateDocumentNumber(type);
    
    // Validate products exist and get their details
    const enrichedLines = [];
    for (const line of lines) {
      const product = await Product.findById(line.product_id);
      if (!product) {
        return res.status(400).json({
          success: false,
          message: `Product not found: ${line.product_id}`
        });
      }
      
      enrichedLines.push({
        ...line,
        sku: product.sku,
        product_name: product.name,
        unit: product.unit,
        // Use defaults if not provided
        unit_cost: line.unit_cost || (type === 'purchase' ? product.default_purchase_price : null),
        unit_price: line.unit_price || (type === 'sale' ? product.default_sale_price : null),
        tax_rate: line.tax_rate !== undefined ? line.tax_rate : product.tax_rate
      });
    }
    
    // Calculate line totals
    enrichedLines.forEach(line => {
      if (line.unit_price) {
        line.line_subtotal = line.quantity * line.unit_price;
        
        // Calculate discount
        if (line.discount && line.discount.value > 0) {
          if (line.discount.type === 'percent') {
            line.line_discount_amount = (line.line_subtotal * line.discount.value) / 100;
          } else {
            line.line_discount_amount = line.discount.value;
          }
        } else {
          line.line_discount_amount = 0;
        }
        
        // Calculate tax
        const taxableAmount = line.line_subtotal - line.line_discount_amount;
        line.line_tax_amount = (taxableAmount * (line.tax_rate || 0)) / 100;
        
        line.line_total = taxableAmount + line.line_tax_amount;
      }
    });
    
    // Calculate document totals
    const totals = {
      subtotal: enrichedLines.reduce((sum, line) => sum + (line.line_subtotal || 0), 0),
      discount: enrichedLines.reduce((sum, line) => sum + (line.line_discount_amount || 0), 0),
      tax: enrichedLines.reduce((sum, line) => sum + (line.line_tax_amount || 0), 0)
    };
    totals.grand_total = totals.subtotal - totals.discount + totals.tax;
    
    const document = new Document({
      type,
      doc_no,
      date: date ? new Date(date) : new Date(),
      party_name,
      reference_no,
      notes,
      lines: enrichedLines,
      totals,
      status
    });
    
    await document.save();
    
    // If document is posted, process inventory immediately
    if (status === 'posted') {
      await processInventoryForDocument(document);
    }
    
    // Create activity log for document creation
    try {
      const { createActivity } = require('../routes/activities');
      let activityTitle = '';
      let activityDescription = '';
      
      switch (type) {
        case 'sale':
          activityTitle = 'New Sale Recorded';
          activityDescription = `Sale ${doc_no} - ${party_name || 'Cash Customer'}`;
          break;
        case 'purchase':
          activityTitle = 'New Purchase Recorded';
          activityDescription = `Purchase ${doc_no} from ${party_name || 'Supplier'}`;
          break;
        case 'adjustment':
          activityTitle = 'Stock Adjustment';
          activityDescription = `Adjustment ${doc_no} - Stock correction`;
          break;
        default:
          activityTitle = 'Document Created';
          activityDescription = `${type} ${doc_no}`;
      }
      
      await createActivity(
        type === 'sale' ? 'sale' : type === 'purchase' ? 'purchase' : 'stock_adjustment',
        activityTitle,
        activityDescription,
        {
          reference_id: document._id.toString(),
          reference_no: doc_no,
          amount: totals.grand_total,
          metadata: {
            document_type: type,
            party_name: party_name,
            status: status,
            line_count: lines.length,
            total_amount: totals.grand_total
          }
        }
      );
    } catch (activityError) {
      console.warn('Failed to create activity log:', activityError.message);
    }
    
    res.status(201).json({
      success: true,
      message: 'Document created successfully',
      data: document
    });
  } catch (error) {
    console.error('Error creating document:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating document',
      error: error.message
    });
  }
};

// Post document (make it affect inventory)
const postDocument = async (req, res) => {
  const session = await mongoose.startSession();
  
  try {
    await session.withTransaction(async () => {
      const { id } = req.params;
      
      const document = await Document.findById(id).session(session);
      if (!document) {
        throw new Error('Document not found');
      }
      
      if (document.status !== 'draft') {
        throw new Error('Only draft documents can be posted');
      }
      
      // Process each line based on document type
      for (let i = 0; i < document.lines.length; i++) {
        const line = document.lines[i];
        const product = await Product.findById(line.product_id).session(session);
        
        if (!product) {
          throw new Error(`Product not found: ${line.product_id}`);
        }
        
        if (document.type === 'purchase' || (document.type === 'adjustment' && line.quantity > 0)) {
          // INFLOW - Create inventory lot and update product
          const unitCost = line.unit_cost || product.default_purchase_price || 0;
          
          // Create inventory lot
          await createInventoryLot({
            session,
            productId: product._id,
            qty: line.quantity,
            costPerUnit: unitCost,
            receivedAt: document.date,
            sourceDocumentId: document._id,
            sourceLineIndex: i,
            sourceDocumentType: document.type,
            sourceDocumentNo: document.doc_no
          });
          
          // Update product quantities and average cost
          const oldQty = product.qty_on_hand;
          const newQty = oldQty + line.quantity;
          const oldValue = oldQty * product.avg_cost;
          const newValue = oldValue + (line.quantity * unitCost);
          const newAvgCost = newQty > 0 ? newValue / newQty : 0;
          
          await Product.updateOne(
            { _id: product._id },
            {
              $inc: { qty_on_hand: line.quantity },
              $set: { avg_cost: newAvgCost }
            },
            { session }
          );
          
          // Create ledger entry
          await new InventoryLedger({
            ts: document.date,
            product_id: product._id,
            direction: 1,
            quantity: line.quantity,
            unit_cost: unitCost,
            document_id: document._id,
            line_index: i,
            document_type: document.type,
            document_no: document.doc_no
          }).save({ session });
          
        } else if (document.type === 'sale' || (document.type === 'adjustment' && line.quantity < 0)) {
          // OUTFLOW - Consume FIFO lots
          const qtyToConsume = Math.abs(line.quantity);
          
          // Check availability
          const availability = await checkInventoryAvailability(product._id, qtyToConsume);
          if (!availability.available) {
            throw new Error(`Insufficient inventory for ${product.sku}. Available: ${availability.availableQty}, Required: ${qtyToConsume}`);
          }
          
          // Consume FIFO lots
          const fifoResult = await consumeFIFO({
            session,
            productId: product._id,
            qty: qtyToConsume
          });
          
          // Update line with COGS data
          document.lines[i].cost_layers = fifoResult.layers;
          document.lines[i].cogs_total = fifoResult.cogsTotal;
          document.lines[i].cogs_per_unit = fifoResult.avgCostPerUnit;
          
          // Update product quantity (avg_cost remains unchanged)
          await Product.updateOne(
            { _id: product._id },
            { $inc: { qty_on_hand: -qtyToConsume } },
            { session }
          );
          
          // Create ledger entry
          await new InventoryLedger({
            ts: document.date,
            product_id: product._id,
            direction: -1,
            quantity: qtyToConsume,
            unit_price: line.unit_price,
            document_id: document._id,
            line_index: i,
            document_type: document.type,
            document_no: document.doc_no
          }).save({ session });
        }
      }
      
      // Update document status
      await Document.updateOne(
        { _id: document._id },
        {
          $set: {
            status: 'posted',
            posted_at: new Date(),
            posted_by: req.user?.name || 'System',
            lines: document.lines // Save updated lines with COGS data
          }
        },
        { session }
      );
    });
    
    // Fetch and return updated document
    const updatedDocument = await Document.findById(req.params.id)
      .populate('lines.product_id', 'sku name unit');
    
    res.json({
      success: true,
      message: 'Document posted successfully',
      data: updatedDocument
    });
  } catch (error) {
    console.error('Error posting document:', error);
    res.status(500).json({
      success: false,
      message: 'Error posting document',
      error: error.message
    });
  } finally {
    await session.endSession();
  }
};

// Update document (only drafts)
const updateDocument = async (req, res) => {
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
    
    const document = await Document.findById(id);
    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }
    
    if (document.status !== 'draft') {
      return res.status(400).json({
        success: false,
        message: 'Only draft documents can be updated'
      });
    }
    
    // Similar logic as create for enriching lines and calculating totals
    // (Implementation would be similar to createDocument)
    
    const updatedDocument = await Document.findByIdAndUpdate(
      id,
      req.body,
      { new: true, runValidators: true }
    );
    
    res.json({
      success: true,
      message: 'Document updated successfully',
      data: updatedDocument
    });
  } catch (error) {
    console.error('Error updating document:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating document',
      error: error.message
    });
  }
};

// Void document (create reversal entries)
const voidDocument = async (req, res) => {
  const session = await mongoose.startSession();
  
  try {
    await session.withTransaction(async () => {
      const { id } = req.params;
      const { reason } = req.body;
      
      const document = await Document.findById(id).session(session);
      if (!document) {
        throw new Error('Document not found');
      }
      
      if (document.status !== 'posted') {
        throw new Error('Only posted documents can be voided');
      }
      
      // Create reversal document
      const reversalDocNo = `REV-${document.doc_no}`;
      
      // Reverse inventory effects
      for (let i = 0; i < document.lines.length; i++) {
        const line = document.lines[i];
        
        if (document.type === 'purchase') {
          // Reverse purchase: consume FIFO lots
          await consumeFIFO({
            session,
            productId: line.product_id,
            qty: line.quantity
          });
          
          await Product.updateOne(
            { _id: line.product_id },
            { $inc: { qty_on_hand: -line.quantity } },
            { session }
          );
          
        } else if (document.type === 'sale') {
          // Reverse sale: add back inventory at original COGS
          if (line.cost_layers && line.cost_layers.length > 0) {
            // Use weighted average of cost layers
            const avgCost = line.cogs_total / line.quantity;
            
            await createInventoryLot({
              session,
              productId: line.product_id,
              qty: line.quantity,
              costPerUnit: avgCost,
              receivedAt: new Date(),
              sourceDocumentId: document._id,
              sourceLineIndex: i,
              sourceDocumentType: 'sale_return',
              sourceDocumentNo: reversalDocNo
            });
            
            await Product.updateOne(
              { _id: line.product_id },
              { $inc: { qty_on_hand: line.quantity } },
              { session }
            );
          }
        }
        
        // Create reversal ledger entry
        await new InventoryLedger({
          ts: new Date(),
          product_id: line.product_id,
          direction: document.type === 'purchase' ? -1 : 1,
          quantity: line.quantity,
          document_id: document._id,
          line_index: i,
          document_type: 'void_reversal',
          document_no: reversalDocNo,
          notes: `Reversal of ${document.doc_no}: ${reason || 'No reason provided'}`
        }).save({ session });
      }
      
      // Mark original document as voided
      await Document.updateOne(
        { _id: document._id },
        {
          $set: {
            status: 'void',
            notes: `${document.notes || ''}\nVOIDED: ${reason || 'No reason provided'}`
          }
        },
        { session }
      );
    });
    
    res.json({
      success: true,
      message: 'Document voided successfully'
    });
  } catch (error) {
    console.error('Error voiding document:', error);
    res.status(500).json({
      success: false,
      message: 'Error voiding document',
      error: error.message
    });
  } finally {
    await session.endSession();
  }
};

module.exports = {
  getDocuments,
  getDocument,
  createDocument,
  postDocument,
  updateDocument,
  voidDocument
};