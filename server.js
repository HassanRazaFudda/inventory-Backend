const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
require('dotenv').config();

// Import routes
const productRoutes = require('./routes/products');
const documentRoutes = require('./routes/documents');
const chartRoutes = require('./routes/charts');
const authRoutes = require('./routes/auth');

// Import models to ensure they're registered
require('./models/Product');
require('./models/Document');
require('./models/InventoryLedger');
require('./models/InventoryLot');
require('./models/Activity');
require('./models/User');

const app = express();

// Middleware
app.use(helmet());
app.use(compression());
app.use(cors({
  origin: '*', // Allow all origins temporarily
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging middleware
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'POS Backend API is running',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'POS Backend API is running',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
  });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/activities', require('./routes/activities').router);
app.use('/api/charts', chartRoutes);

// Dashboard/reports endpoints
app.get('/api/dashboard/stats', async (req, res) => {
  try {
    const Document = require('./models/Document');
    const Product = require('./models/Product');

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // Today's sales
    const todaysSales = await Document.aggregate([
      {
        $match: {
          type: 'sale',
          status: 'posted',
          date: { $gte: today, $lt: tomorrow }
        }
      },
      {
        $group: {
          _id: null,
          total_sales: { $sum: '$totals.grand_total' },
          total_profit: {
            $sum: {
              $subtract: [
                '$totals.grand_total',
                {
                  $sum: {
                    $map: {
                      input: '$lines',
                      as: 'line',
                      in: { $ifNull: ['$$line.cogs_total', 0] }
                    }
                  }
                }
              ]
            }
          },
          transaction_count: { $sum: 1 }
        }
      }
    ]);

    const salesData = todaysSales[0] || { total_sales: 0, total_profit: 0, transaction_count: 0 };

    // Product counts
    const productStats = await Product.aggregate([
      {
        $group: {
          _id: null,
          total_products: { $sum: { $cond: ['$is_active', 1, 0] } },
          low_stock_count: {
            $sum: {
              $cond: [
                {
                  $and: [
                    '$is_active',
                    { $lte: ['$qty_on_hand', '$min_stock_level'] }
                  ]
                },
                1,
                0
              ]
            }
          },
          total_stock_value: {
            $sum: {
              $multiply: ['$qty_on_hand', '$avg_cost']
            }
          }
        }
      }
    ]);

    const prodStats = productStats[0] || {
      total_products: 0,
      low_stock_count: 0,
      total_stock_value: 0
    };

    res.json({
      success: true,
      data: {
        todays_sales: Math.round(salesData.total_sales * 100) / 100,
        todays_profit: Math.round(salesData.total_profit * 100) / 100,
        todays_transactions: salesData.transaction_count,
        total_products: prodStats.total_products,
        low_stock_count: prodStats.low_stock_count,
        total_stock_value: Math.round(prodStats.total_stock_value * 100) / 100
      }
    });
  } catch (error) {
    console.error('Error fetching dashboard stats:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching dashboard stats',
      error: error.message
    });
  }
});

// Reports endpoints
app.get('/api/reports/sales', async (req, res) => {
  try {
    const { date_from, date_to, limit = 100 } = req.query;
    const Document = require('./models/Document');

    const query = {
      type: 'sale',
      status: 'posted'
    };

    if (date_from || date_to) {
      query.date = {};
      if (date_from) query.date.$gte = new Date(date_from);
      if (date_to) query.date.$lte = new Date(date_to);
    }

    const sales = await Document.find(query)
      .sort({ date: -1 })
      .limit(parseInt(limit))
      .populate('lines.product_id', 'sku name')
      .lean();

    res.json({
      success: true,
      data: sales
    });
  } catch (error) {
    console.error('Error fetching sales report:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching sales report',
      error: error.message
    });
  }
});

app.get('/api/reports/inventory-valuation', async (req, res) => {
  try {
    const InventoryLedger = require('./models/InventoryLedger');

    const valuation = await InventoryLedger.getStockValuation();

    res.json({
      success: true,
      data: valuation
    });
  } catch (error) {
    console.error('Error fetching inventory valuation:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching inventory valuation',
      error: error.message
    });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    message: 'Internal server error',
    error: process.env.NODE_ENV === 'development' ? err.message : 'Something went wrong'
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.path} not found`
  });
});

// MongoDB connection
const connectDB = async () => {
  try {
    const mongoURI = process.env.MONGODB_URI || 'mongodb://localhost:27017/pos_inventory';

    await mongoose.connect(mongoURI);

    console.log('✅ Connected to MongoDB:', mongoURI.replace(/\/\/.*@/, '//***:***@'));


  } catch (error) {
    console.error('❌ MongoDB connection error:', error.message);
    process.exit(1);
  }
};

// Start server
const PORT = process.env.PORT || 5001;

const startServer = async () => {
  await connectDB();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 POS Backend Server running on port ${PORT}`);
    console.log(`📊 Dashboard: http://localhost:${PORT}/health`);
    console.log(`🔗 MongoDB: ${mongoose.connection.readyState === 1 ? 'Connected' : 'Disconnected'}`);
  });
};

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down server gracefully...');
  await mongoose.connection.close();
  console.log('✅ MongoDB connection closed');
  process.exit(0);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

startServer().catch(console.error);

module.exports = app;