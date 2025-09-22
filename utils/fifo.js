const InventoryLot = require('../models/InventoryLot');
const mongoose = require('mongoose');

/**
 * FIFO consumption utility
 * Consumes inventory lots in First-In-First-Out order
 * 
 * @param {Object} params - Parameters object
 * @param {mongoose.ClientSession} params.session - MongoDB session for transactions
 * @param {ObjectId} params.productId - Product ID
 * @param {Number} params.qty - Quantity to consume
 * @returns {Object} - { layers: Array, cogsTotal: Number }
 */
async function consumeFIFO({ session, productId, qty }) {
  if (!productId || !qty || qty <= 0) {
    throw new Error('Invalid productId or quantity for FIFO consumption');
  }

  let remaining = qty;
  let cogsTotal = 0;
  const layers = [];

  // Get available lots in FIFO order (oldest first)
  const lots = await InventoryLot.find({
    product_id: productId,
    qty_remaining: { $gt: 0 },
    is_active: true
  })
  .sort({ received_at: 1, _id: 1 })
  .session(session);

  if (lots.length === 0) {
    const error = new Error(`No inventory lots available for product ${productId}`);
    error.code = 'NO_LOTS_AVAILABLE';
    throw error;
  }

  // Calculate total available quantity
  const totalAvailable = lots.reduce((sum, lot) => sum + lot.qty_remaining, 0);
  
  if (totalAvailable < remaining) {
    const error = new Error(`Insufficient inventory. Available: ${totalAvailable}, Required: ${qty}`);
    error.code = 'INSUFFICIENT_INVENTORY';
    error.available = totalAvailable;
    error.required = qty;
    throw error;
  }

  // Consume lots in FIFO order
  for (const lot of lots) {
    if (remaining <= 0) break;
    
    const take = Math.min(remaining, lot.qty_remaining);
    if (take <= 0) continue;

    // Update lot quantity
    await InventoryLot.updateOne(
      { _id: lot._id },
      { 
        $inc: { qty_remaining: -take },
        $set: { updatedAt: new Date() }
      },
      { session }
    );

    // Add to cost layers
    layers.push({
      lot_id: lot._id,
      qty: take,
      cost_per_unit: lot.cost_per_unit,
      received_at: lot.received_at,
      source_document_no: lot.source_document_no
    });

    cogsTotal += take * lot.cost_per_unit;
    remaining -= take;

    // Log the consumption
    console.log(`Consumed ${take} units from lot ${lot._id} at cost ${lot.cost_per_unit}`);
  }

  // Final check (should never happen due to earlier validation)
  if (remaining > 0) {
    const error = new Error(`FIFO consumption failed: ${remaining} units still remaining`);
    error.code = 'FIFO_CONSUMPTION_FAILED';
    throw error;
  }

  return {
    layers,
    cogsTotal: Math.round(cogsTotal * 100) / 100, // Round to 2 decimal places
    avgCostPerUnit: Math.round((cogsTotal / qty) * 100) / 100
  };
}

/**
 * Creates a new inventory lot (for purchases and positive adjustments)
 * 
 * @param {Object} params - Parameters object
 * @param {mongoose.ClientSession} params.session - MongoDB session
 * @param {ObjectId} params.productId - Product ID
 * @param {Number} params.qty - Quantity received
 * @param {Number} params.costPerUnit - Cost per unit
 * @param {Date} params.receivedAt - When received
 * @param {ObjectId} params.sourceDocumentId - Source document ID
 * @param {Number} params.sourceLineIndex - Line index in source document
 * @param {String} params.sourceDocumentType - Type of source document
 * @param {String} params.sourceDocumentNo - Source document number
 * @param {Object} params.additionalData - Additional lot data (batch_no, expiry_date, etc.)
 * @returns {Object} - Created lot
 */
async function createInventoryLot({
  session,
  productId,
  qty,
  costPerUnit,
  receivedAt,
  sourceDocumentId,
  sourceLineIndex,
  sourceDocumentType,
  sourceDocumentNo,
  additionalData = {}
}) {
  if (!productId || !qty || qty <= 0 || costPerUnit === null || costPerUnit === undefined || costPerUnit < 0) {
    throw new Error('Invalid parameters for creating inventory lot');
  }

  const lotData = {
    product_id: productId,
    received_at: receivedAt || new Date(),
    qty_received: qty,
    qty_remaining: qty,
    cost_per_unit: costPerUnit,
    source_document_id: sourceDocumentId,
    source_line_index: sourceLineIndex,
    source_document_type: sourceDocumentType,
    source_document_no: sourceDocumentNo,
    ...additionalData
  };

  const lot = new InventoryLot(lotData);
  await lot.save({ session });

  console.log(`Created inventory lot ${lot._id} for ${qty} units at cost ${costPerUnit}`);
  
  return lot;
}

/**
 * Gets the current FIFO valuation for a product
 * 
 * @param {ObjectId} productId - Product ID
 * @returns {Object} - { totalQty, totalValue, avgCost, lots }
 */
async function getFIFOValuation(productId) {
  const lots = await InventoryLot.find({
    product_id: productId,
    qty_remaining: { $gt: 0 },
    is_active: true
  })
  .sort({ received_at: 1, _id: 1 })
  .select('qty_remaining cost_per_unit received_at source_document_no');

  let totalQty = 0;
  let totalValue = 0;

  lots.forEach(lot => {
    totalQty += lot.qty_remaining;
    totalValue += lot.qty_remaining * lot.cost_per_unit;
  });

  return {
    totalQty,
    totalValue: Math.round(totalValue * 100) / 100,
    avgCost: totalQty > 0 ? Math.round((totalValue / totalQty) * 100) / 100 : 0,
    lotCount: lots.length,
    lots: lots.map(lot => ({
      id: lot._id,
      qty: lot.qty_remaining,
      cost: lot.cost_per_unit,
      value: Math.round((lot.qty_remaining * lot.cost_per_unit) * 100) / 100,
      receivedAt: lot.received_at,
      sourceDoc: lot.source_document_no
    }))
  };
}

/**
 * Validates if sufficient inventory is available for consumption
 * 
 * @param {ObjectId} productId - Product ID
 * @param {Number} requiredQty - Required quantity
 * @returns {Object} - { available: boolean, availableQty: number, shortage: number }
 */
async function checkInventoryAvailability(productId, requiredQty) {
  const lots = await InventoryLot.find({
    product_id: productId,
    qty_remaining: { $gt: 0 },
    is_active: true
  })
  .select('qty_remaining');

  const availableQty = lots.reduce((sum, lot) => sum + lot.qty_remaining, 0);
  const shortage = Math.max(0, requiredQty - availableQty);

  return {
    available: availableQty >= requiredQty,
    availableQty,
    shortage,
    lotCount: lots.length
  };
}

module.exports = {
  consumeFIFO,
  createInventoryLot,
  getFIFOValuation,
  checkInventoryAvailability
};