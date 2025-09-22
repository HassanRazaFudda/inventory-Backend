const mongoose = require('mongoose');
require('dotenv').config();

// Import models
const Product = require('../models/Product');
const Document = require('../models/Document');
const InventoryLedger = require('../models/InventoryLedger');
const InventoryLot = require('../models/InventoryLot');

// Sample Pakistani auto parts products
const sampleProducts = [
  {
    sku: 'EO-5W30-1L',
    name: 'Engine Oil 5W-30 1 Liter',
    description: 'High-quality synthetic engine oil for petrol engines',
    category: 'Engine Oil',
    default_purchase_price: 800,
    default_sale_price: 1200,
    tax_rate: 17,
    unit: 'liter',
    min_stock_level: 10,
    max_stock_level: 100,
    supplier_name: 'Mobil Pakistan',
    supplier_code: 'MOB-001'
  },
  {
    sku: 'BP-DISC-275',
    name: 'Brake Disc Front 275mm',
    description: 'Premium brake disc for Corolla/Civic front axle',
    category: 'Brake Parts',
    default_purchase_price: 3500,
    default_sale_price: 5200,
    tax_rate: 17,
    unit: 'piece',
    min_stock_level: 5,
    max_stock_level: 20,
    supplier_name: 'Atlas Parts Ltd',
    supplier_code: 'ATP-001'
  },
  {
    sku: 'AF-STD-001',
    name: 'Air Filter Standard',
    description: 'Paper air filter for Japanese cars 1300-1600cc',
    category: 'Filters',
    default_purchase_price: 450,
    default_sale_price: 750,
    tax_rate: 17,
    unit: 'piece',
    min_stock_level: 15,
    max_stock_level: 50,
    supplier_name: 'Sakura Filters',
    supplier_code: 'SAK-001'
  },
  {
    sku: 'SP-NGK-BKR6E',
    name: 'Spark Plug NGK BKR6E',
    description: 'Iridium spark plug for Honda/Toyota engines',
    category: 'Ignition Parts',
    default_purchase_price: 650,
    default_sale_price: 950,
    tax_rate: 17,
    unit: 'piece',
    min_stock_level: 20,
    max_stock_level: 100,
    supplier_name: 'NGK Pakistan',
    supplier_code: 'NGK-001'
  },
  {
    sku: 'BT-ACID-60AH',
    name: 'Car Battery 60AH Dry Charged',
    description: 'Maintenance-free car battery 12V 60AH',
    category: 'Electrical',
    default_purchase_price: 8500,
    default_sale_price: 12000,
    tax_rate: 17,
    unit: 'piece',
    min_stock_level: 3,
    max_stock_level: 15,
    supplier_name: 'Exide Pakistan',
    supplier_code: 'EXD-001'
  }
];

// Sample purchase document with opening stock
const createOpeningStockDocument = () => {
  return {
    type: 'purchase',
    doc_no: 'PUR-2501-0001',
    date: new Date('2025-01-01'),
    party_type: 'internal',
    party_name: 'Opening Stock',
    reference_no: 'OPENING-001',
    notes: 'Opening stock for POS system launch',
    lines: [
      {
        product_id: null, // Will be set after product creation
        sku: 'EO-5W30-1L',
        product_name: 'Engine Oil 5W-30 1 Liter',
        quantity: 50,
        unit_cost: 800,
        unit: 'liter',
        tax_rate: 17
      },
      {
        product_id: null,
        sku: 'BP-DISC-275',
        product_name: 'Brake Disc Front 275mm',
        quantity: 10,
        unit_cost: 3500,
        unit: 'piece',
        tax_rate: 17
      },
      {
        product_id: null,
        sku: 'AF-STD-001',
        product_name: 'Air Filter Standard',
        quantity: 25,
        unit_cost: 450,
        unit: 'piece',
        tax_rate: 17
      },
      {
        product_id: null,
        sku: 'SP-NGK-BKR6E',
        product_name: 'Spark Plug NGK BKR6E',
        quantity: 40,
        unit_cost: 650,
        unit: 'piece',
        tax_rate: 17
      },
      {
        product_id: null,
        sku: 'BT-ACID-60AH',
        product_name: 'Car Battery 60AH Dry Charged',
        quantity: 5,
        unit_cost: 8500,
        unit: 'piece',
        tax_rate: 17
      }
    ],
    status: 'draft'
  };
};

const seedDatabase = async () => {
  const session = await mongoose.startSession();
  
  try {
    console.log('🌱 Starting database seeding...');
    
    await session.withTransaction(async () => {
      // Clear existing data
      console.log('🧹 Clearing existing data...');
      await Product.deleteMany({}).session(session);
      await Document.deleteMany({}).session(session);
      await InventoryLedger.deleteMany({}).session(session);
      await InventoryLot.deleteMany({}).session(session);
      
      // Create products
      console.log('📦 Creating sample products...');
      const createdProducts = await Product.create(sampleProducts, { session });
      
      console.log(`✅ Created ${createdProducts.length} products`);
      
      // Create opening stock document
      console.log('📋 Creating opening stock document...');
      const openingDoc = createOpeningStockDocument();
      
      // Map product IDs to document lines
      openingDoc.lines.forEach(line => {
        const product = createdProducts.find(p => p.sku === line.sku);
        if (product) {
          line.product_id = product._id;
        }
      });
      
      // Calculate line totals
      openingDoc.lines.forEach(line => {
        line.line_subtotal = line.quantity * line.unit_cost;
        line.line_discount_amount = 0;
        line.line_tax_amount = (line.line_subtotal * line.tax_rate) / 100;
        line.line_total = line.line_subtotal + line.line_tax_amount;
      });
      
      // Calculate document totals
      openingDoc.totals = {
        subtotal: openingDoc.lines.reduce((sum, line) => sum + line.line_subtotal, 0),
        discount: 0,
        tax: openingDoc.lines.reduce((sum, line) => sum + line.line_tax_amount, 0)
      };
      openingDoc.totals.grand_total = openingDoc.totals.subtotal + openingDoc.totals.tax;
      
      const document = await Document.create([openingDoc], { session });
      console.log('✅ Created opening stock document');
      
      // Post the document to create inventory lots and update product quantities
      console.log('📝 Posting opening stock document...');
      const doc = document[0];
      
      for (let i = 0; i < doc.lines.length; i++) {
        const line = doc.lines[i];
        const product = createdProducts.find(p => p._id.equals(line.product_id));
        
        if (product) {
          // Create inventory lot
          await InventoryLot.create([{
            product_id: product._id,
            received_at: doc.date,
            qty_received: line.quantity,
            qty_remaining: line.quantity,
            cost_per_unit: line.unit_cost,
            source_document_id: doc._id,
            source_line_index: i,
            source_document_type: 'purchase',
            source_document_no: doc.doc_no,
            batch_no: `BATCH-${doc.doc_no}-${i + 1}`
          }], { session });
          
          // Update product stock and cost
          const newQty = line.quantity;
          const newAvgCost = line.unit_cost; // First purchase sets the average cost
          
          await Product.updateOne(
            { _id: product._id },
            {
              qty_on_hand: newQty,
              avg_cost: newAvgCost
            },
            { session }
          );
          
          // Create ledger entry
          await InventoryLedger.create([{
            ts: doc.date,
            product_id: product._id,
            direction: 1,
            quantity: line.quantity,
            unit_cost: line.unit_cost,
            document_id: doc._id,
            line_index: i,
            document_type: 'purchase',
            document_no: doc.doc_no,
            notes: 'Opening stock entry'
          }], { session });
        }
      }
      
      // Mark document as posted
      await Document.updateOne(
        { _id: doc._id },
        {
          status: 'posted',
          posted_at: new Date(),
          posted_by: 'System Seed'
        },
        { session }
      );
      
      console.log('✅ Opening stock document posted successfully');
      
      // Create a sample sale to demonstrate FIFO
      console.log('💰 Creating sample sale document...');
      
      const saleDoc = {
        type: 'sale',
        doc_no: 'SAL-2501-0001',
        date: new Date(),
        party_type: 'customer',
        party_name: 'Ahmed Motors',
        reference_no: 'CUST-001',
        notes: 'Sample sale for system demonstration',
        lines: [
          {
            product_id: createdProducts.find(p => p.sku === 'EO-5W30-1L')._id,
            sku: 'EO-5W30-1L',
            product_name: 'Engine Oil 5W-30 1 Liter',
            quantity: 3,
            unit_price: 1200,
            unit: 'liter',
            tax_rate: 17
          },
          {
            product_id: createdProducts.find(p => p.sku === 'SP-NGK-BKR6E')._id,
            sku: 'SP-NGK-BKR6E',
            product_name: 'Spark Plug NGK BKR6E',
            quantity: 4,
            unit_price: 950,
            unit: 'piece',
            tax_rate: 17
          }
        ],
        status: 'draft'
      };
      
      // Calculate sale totals
      saleDoc.lines.forEach(line => {
        line.line_subtotal = line.quantity * line.unit_price;
        line.line_discount_amount = 0;
        line.line_tax_amount = (line.line_subtotal * line.tax_rate) / 100;
        line.line_total = line.line_subtotal + line.line_tax_amount;
      });
      
      saleDoc.totals = {
        subtotal: saleDoc.lines.reduce((sum, line) => sum + line.line_subtotal, 0),
        discount: 0,
        tax: saleDoc.lines.reduce((sum, line) => sum + line.line_tax_amount, 0)
      };
      saleDoc.totals.grand_total = saleDoc.totals.subtotal + saleDoc.totals.tax;
      
      const saleDocument = await Document.create([saleDoc], { session });
      console.log('✅ Created sample sale document (draft)');
      
      console.log('\n🎉 Database seeding completed successfully!');
      console.log('\n📊 Summary:');
      console.log(`   Products created: ${createdProducts.length}`);
      console.log(`   Opening stock document: ${doc.doc_no} (Posted)`);
      console.log(`   Sample sale document: ${saleDocument[0].doc_no} (Draft)`);
      console.log(`   Total stock value: Rs. ${doc.totals.grand_total.toLocaleString()}`);
      
      // Display product stock levels
      console.log('\n📦 Current Stock Levels:');
      const updatedProducts = await Product.find({ is_active: true }).session(session);
      updatedProducts.forEach(product => {
        console.log(`   ${product.sku}: ${product.qty_on_hand} ${product.unit} @ Rs.${product.avg_cost}/unit`);
      });
      
    });
    
  } catch (error) {
    console.error('❌ Error seeding database:', error);
    throw error;
  } finally {
    await session.endSession();
  }
};

// Connect to MongoDB and seed
const connectAndSeed = async () => {
  try {
    const mongoURI = process.env.MONGODB_URI || 'mongodb://localhost:27017/pos_inventory';
    
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(mongoURI);
    
    console.log('✅ Connected to MongoDB');
    
    await seedDatabase();
    
  } catch (error) {
    console.error('❌ Seeding failed:', error.message);
    process.exit(1);
  } finally {
    console.log('🔌 Closing MongoDB connection...');
    await mongoose.connection.close();
    console.log('✅ MongoDB connection closed');
    process.exit(0);
  }
};

// Run if called directly
if (require.main === module) {
  connectAndSeed().catch(console.error);
}

module.exports = { seedDatabase, sampleProducts };