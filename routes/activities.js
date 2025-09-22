const express = require('express');
const router = express.Router();
const Activity = require('../models/Activity');

// Get recent activities
router.get('/recent', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    const activities = await Activity
      .find()
      .sort({ timestamp: -1 })
      .limit(limit)
      .lean();

    res.json(activities);
  } catch (error) {
    console.error('Error fetching activities:', error);
    res.status(500).json({ error: 'Failed to fetch activities' });
  }
});

// Get activities by type
router.get('/by-type/:type', async (req, res) => {
  try {
    const { type } = req.params;
    const limit = parseInt(req.query.limit) || 10;
    
    const activities = await Activity
      .find({ type })
      .sort({ timestamp: -1 })
      .limit(limit)
      .lean();

    res.json(activities);
  } catch (error) {
    console.error('Error fetching activities by type:', error);
    res.status(500).json({ error: 'Failed to fetch activities' });
  }
});

// Get activities for dashboard
router.get('/dashboard', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 5;
    
    const activities = await Activity
      .find()
      .sort({ timestamp: -1 })
      .limit(limit)
      .select('type title description amount timestamp reference_no')
      .lean();

    // Format for frontend
    const formattedActivities = activities.map(activity => ({
      id: activity._id,
      type: activity.type,
      description: activity.title,
      details: activity.description,
      amount: activity.amount,
      timestamp: activity.timestamp,
      status: 'completed'
    }));

    res.json(formattedActivities);
  } catch (error) {
    console.error('Error fetching dashboard activities:', error);
    res.status(500).json({ error: 'Failed to fetch dashboard activities' });
  }
});

// Create activity helper function
const createActivity = async (type, title, description, options = {}) => {
  try {
    const activity = new Activity({
      type,
      title,
      description,
      amount: options.amount || null,
      reference_id: options.reference_id || null,
      reference_no: options.reference_no || null,
      metadata: options.metadata || {},
      user_id: options.user_id || 'system'
    });

    await activity.save();
    return activity;
  } catch (error) {
    console.error('Error creating activity:', error);
    throw error;
  }
};

module.exports = { router, createActivity };