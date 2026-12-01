import { connectDB, disconnectDB } from '../config/db.js';
import { logger } from '../utils/logger.js';

// Import all models so Mongoose registers every schema & index
import '../models/ActivityLog.model.js';
import '../models/Branch.model.js';
import '../models/Company.model.js';
import '../models/Customer.model.js';
import '../models/DeliveryAgent.model.js';
import '../models/DeliveryRoute.model.js';
import '../models/DeliveryTrip.model.js';
import '../models/Inventory.model.js';
import '../models/InventoryTransaction.model.js';
import '../models/Invoice.model.js';
import '../models/Notification.model.js';
import '../models/Payment.model.js';
import '../models/RefundDispute.model.js';
import '../models/Settlement.model.js';
import '../models/Shipment.model.js';
import '../models/ShipmentEvent.model.js';
import '../models/Subscription.model.js';
import '../models/SubscriptionPlan.model.js';
import '../models/User.model.js';
import '../models/Vehicle.model.js';
import '../models/Warehouse.model.js';
import mongoose from 'mongoose';

async function syncAllIndexes() {
  try {
    await connectDB();
    const modelNames = mongoose.modelNames();
    for (const name of modelNames) {
      await mongoose.model(name).syncIndexes();
      logger.info('Synced indexes for model', { model: name });
    }
    logger.info('All MongoDB indexes synchronized successfully', {
      modelCount: modelNames.length,
    });
    await disconnectDB();
    process.exit(0);
  } catch (error) {
    logger.error('Failed to sync MongoDB indexes', { message: error.message });
    await disconnectDB();
    process.exit(1);
  }
}

syncAllIndexes();
