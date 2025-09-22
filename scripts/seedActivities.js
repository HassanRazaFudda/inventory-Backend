const mongoose = require('mongoose');
require('dotenv').config();

const Activity = require('../models/Activity');

const sampleActivities = [
  {
    type: 'sale',
    title: 'Sale completed for Rs 2,400',
    description: 'Engine Oil 5W-30 sold to Ahmad Motors',
    amount: 2400,
    reference_no: 'SALE-001',
    timestamp: new Date(Date.now() - 1000 * 60 * 15) // 15 minutes ago
  },
  {
    type: 'product_added',
    title: 'New product added',
    description: 'Brake Disc Set - Honda Civic added to inventory',
    amount: 5200,
    reference_no: 'BP-DISC-275',
    timestamp: new Date(Date.now() - 1000 * 60 * 45) // 45 minutes ago
  },
  {
    type: 'low_stock_alert',
    title: 'Low stock alert',
    description: 'Oil Filter MANN W610 below minimum level',
    reference_no: 'OF-MANN-W610',
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 2) // 2 hours ago
  },
  {
    type: 'purchase',
    title: 'Purchase recorded for Rs 8,500',
    description: 'Stock replenishment from Karachi Auto Parts',
    amount: 8500,
    reference_no: 'PUR-001',
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 4) // 4 hours ago
  },
  {
    type: 'sale',
    title: 'Sale completed for Rs 1,200',
    description: 'Oil Filter sold to walk-in customer',
    amount: 1200,
    reference_no: 'SALE-002',
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 6) // 6 hours ago
  },
  {
    type: 'product_added',
    title: 'New product added',
    description: 'Car Battery 60AH Dry Charged added to inventory',
    amount: 12000,
    reference_no: 'BT-ACID-60AH',
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 8) // 8 hours ago
  }
];

async function seedActivities() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');

    // Clear existing activities
    await Activity.deleteMany({});
    console.log('Cleared existing activities');

    // Insert sample activities
    await Activity.insertMany(sampleActivities);
    console.log('Sample activities inserted successfully');

    console.log('Activity seeding completed!');
    process.exit(0);
  } catch (error) {
    console.error('Error seeding activities:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  seedActivities();
}

module.exports = { seedActivities, sampleActivities };