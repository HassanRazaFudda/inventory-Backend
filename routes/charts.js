const express = require('express');
const router = express.Router();
const Document = require('../models/Document');

// Get weekly sales vs profit chart data
router.get('/weekly-sales-profit', async (req, res) => {
    try {
        const endDate = new Date();
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - 7);

        const salesData = await Document.aggregate([
            {
                $match: {
                    type: 'sale',
                    status: 'posted',
                    date: { $gte: startDate, $lte: endDate }
                }
            },
            {
                $group: {
                    _id: {
                        $dateToString: { format: "%Y-%m-%d", date: "$date" }
                    },
                    sales: { $sum: '$totals.grand_total' },
                    profit: {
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
                    transactions: { $sum: 1 }
                }
            },
            {
                $sort: { _id: 1 }
            }
        ]);

        // Fill in missing dates with zero values
        const chartData = [];
        const currentDate = new Date(startDate);

        while (currentDate <= endDate) {
            const dateStr = currentDate.toISOString().split('T')[0];
            const existingData = salesData.find(d => d._id === dateStr);

            chartData.push({
                date: dateStr,
                sales: existingData ? Math.round(existingData.sales * 100) / 100 : 0,
                profit: existingData ? Math.round(existingData.profit * 100) / 100 : 0,
                transactions: existingData ? existingData.transactions : 0
            });

            currentDate.setDate(currentDate.getDate() + 1);
        }

        res.json({
            success: true,
            data: chartData
        });
    } catch (error) {
        console.error('Error fetching weekly chart data:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching weekly chart data',
            error: error.message
        });
    }
});

// Get monthly sales vs profit chart data
router.get('/monthly-sales-profit', async (req, res) => {
    try {
        const endDate = new Date();
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - 30);

        const salesData = await Document.aggregate([
            {
                $match: {
                    type: 'sale',
                    status: 'posted',
                    date: { $gte: startDate, $lte: endDate }
                }
            },
            {
                $group: {
                    _id: {
                        $dateToString: { format: "%Y-%m-%d", date: "$date" }
                    },
                    sales: { $sum: '$totals.grand_total' },
                    profit: {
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
                    }
                }
            },
            {
                $sort: { _id: 1 }
            }
        ]);

        res.json({
            success: true,
            data: salesData.map(d => ({
                date: d._id,
                sales: Math.round(d.sales * 100) / 100,
                profit: Math.round(d.profit * 100) / 100
            }))
        });
    } catch (error) {
        console.error('Error fetching monthly chart data:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching monthly chart data',
            error: error.message
        });
    }
});

// Get top selling products chart data
router.get('/top-products', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 5;
        const days = parseInt(req.query.days) || 7;

        const startDate = new Date();
        startDate.setDate(startDate.getDate() - days);

        const topProducts = await Document.aggregate([
            {
                $match: {
                    type: 'sale',
                    status: 'posted',
                    date: { $gte: startDate }
                }
            },
            {
                $unwind: '$lines'
            },
            {
                $group: {
                    _id: '$lines.sku',
                    product_name: { $first: '$lines.product_name' },
                    total_qty: { $sum: '$lines.quantity' },
                    total_sales: { $sum: '$lines.line_total' },
                    total_profit: {
                        $sum: {
                            $multiply: [
                                '$lines.quantity',
                                { $subtract: ['$lines.unit_price', '$lines.unit_cost'] }
                            ]
                        }
                    }
                }
            },
            {
                $sort: { total_sales: -1 }
            },
            {
                $limit: limit
            }
        ]);

        res.json({
            success: true,
            data: topProducts.map(product => ({
                sku: product._id,
                name: product.product_name,
                quantity: product.total_qty,
                sales: Math.round(product.total_sales * 100) / 100,
                profit: Math.round(product.total_profit * 100) / 100
            }))
        });
    } catch (error) {
        console.error('Error fetching top products:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching top products',
            error: error.message
        });
    }
});

module.exports = router;