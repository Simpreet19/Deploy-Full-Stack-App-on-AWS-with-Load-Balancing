const mongoose = require('mongoose');
const Account = require('../models/Account');

/**
 * Transfers a specified amount of money between two accounts using a MongoDB Transaction.
 * This ensures that the debit and credit operations are atomic (all or nothing).
 * It also includes a crucial balance check.
 * * NOTE: MongoDB must be running as a Replica Set for transactions to work.
 */
const transferFunds = async (req, res) => {
  const { fromAccount, toAccount, amount } = req.body;
  const transferAmount = parseFloat(amount);

  if (!fromAccount || !toAccount || !transferAmount || transferAmount <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid transfer details or amount.' });
  }

  // --- Start Transaction ---
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    // 1. Find and Lock Accounts within the Transaction
    // Use findOneAndUpdate with $inc for atomic updates and to lock the documents
    // We fetch the 'from' account's balance first for the validation check

    const sender = await Account.findOne({ accountNumber: fromAccount }).session(session);

    if (!sender) {
      throw new Error('Sender account not found.');
    }

    if (sender.balance < transferAmount) {
      // This is the core Balance Validation check
      throw new Error('Insufficient funds in the sender account.');
    }

    const receiver = await Account.findOne({ accountNumber: toAccount }).session(session);

    if (!receiver) {
        // Since we didn't update sender yet, no need to manually revert. 
        // AbortTransaction will handle it.
        throw new Error('Receiver account not found.');
    }

    // 2. Perform the Debit (Update Sender)
    // We use a separate update step to utilize the balance check from step 1
    const updatedSender = await Account.findOneAndUpdate(
      { accountNumber: fromAccount },
      { $inc: { balance: -transferAmount } },
      { new: true, session } // 'new: true' returns the updated doc
    );
    
    // Safety check (optional, but good practice)
    if (!updatedSender || updatedSender.balance < 0) {
      // This case should be caught by the mongoose 'min' validator, but we handle it explicitly
      throw new Error('Debit failed or resulted in a negative balance.');
    }

    // 3. Perform the Credit (Update Receiver)
    const updatedReceiver = await Account.findOneAndUpdate(
      { accountNumber: toAccount },
      { $inc: { balance: transferAmount } },
      { new: true, session }
    );
    
    if (!updatedReceiver) {
        throw new Error('Credit to receiver failed.');
    }

    // 4. Commit the Transaction
    await session.commitTransaction();
    
    res.status(200).json({ 
      success: true, 
      message: 'Transfer successful', 
      details: {
        from: updatedSender.accountNumber,
        to: updatedReceiver.accountNumber,
        amount: transferAmount,
        senderNewBalance: updatedSender.balance,
      } 
    });

  } catch (error) {
    // 5. Abort Transaction on Error (Rollback)
    await session.abortTransaction();
    console.error('Transaction aborted due to error:', error.message);
    
    // Handle specific errors for a cleaner API response
    let status = 500;
    let message = 'Transaction failed.';
    
    if (error.message.includes('Insufficient funds')) {
        status = 403;
        message = 'Transfer failed: Insufficient funds.';
    } else if (error.message.includes('not found')) {
        status = 404;
        message = `Transfer failed: ${error.message}`;
    }

    res.status(status).json({ success: false, message: message });

  } finally {
    // 6. End Session
    session.endSession();
  }
};

/**
 * Helper to create an account for testing
 */
const createAccount = async (req, res) => {
    try {
        const account = await Account.create(req.body);
        res.status(201).json({ success: true, data: account });
    } catch (error) {
        res.status(400).json({ success: false, message: error.message });
    }
};

/**
 * Helper to get an account's balance
 */
const getAccount = async (req, res) => {
    try {
        const account = await Account.findOne({ accountNumber: req.params.accountNumber });
        if (!account) {
            return res.status(404).json({ success: false, message: 'Account not found' });
        }
        res.status(200).json({ success: true, data: account });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
  transferFunds,
  createAccount,
  getAccount,
};