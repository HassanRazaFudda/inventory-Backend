const mongoose = require('mongoose');
const User = require('../models/User');
require('dotenv').config();

const seedDefaultUser = async () => {
    try {
        // Connect to MongoDB
        await mongoose.connect(process.env.MONGODB_URI);
        console.log('Connected to MongoDB');

        // Check if admin user already exists
        const existingAdmin = await User.findOne({ email: 'admin@posystem.com' });

        if (existingAdmin) {
            console.log('Admin user already exists');
            process.exit(0);
        }

        // Create default admin user
        const adminUser = new User({
            email: 'admin@posystem.com',
            password: '123456', // This will be hashed by the pre-save hook
            name: 'Admin User',
            role: 'admin'
        });

        await adminUser.save();
        console.log('Default admin user created successfully');
        console.log('Email: admin@posystem.com');
        console.log('Password: 123456');

        // Create a regular demo user
        const demoUser = new User({
            email: 'demo@posystem.com',
            password: '123456',
            name: 'Demo User',
            role: 'user'
        });

        await demoUser.save();
        console.log('Demo user created successfully');
        console.log('Email: demo@posystem.com');
        console.log('Password: 123456');

        process.exit(0);
    } catch (error) {
        console.error('Error seeding users:', error);
        process.exit(1);
    }
};

seedDefaultUser();
