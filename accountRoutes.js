const express = require('express');
const { transferFunds, createAccount, getAccount } = require('../controllers/accountController');

const router = express.Router();

// Public Routes
router.route('/').post(createAccount); // Create new account
router.route('/:accountNumber').get(getAccount); // Get account details

// Core Transfer Route
router.post('/transfer', transferFunds);

module.exports = router;