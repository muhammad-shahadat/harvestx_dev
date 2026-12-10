import {
  findBuyerProfile,
  findFarmerProfile,
  findLatestApplication,
} from '../models/profileModel.js';
import { findOwnUser } from '../models/userModel.js';

// FR-35e. `userId` and `permissions` come from req.user.
export const getOwnProfile = async (client, { id: userId, permissions }) => {
  const user = await findOwnUser(client, userId);
  return {
    ...user,
    permissions,
    farmer_profile: await findFarmerProfile(client, userId),
    buyer_profile: await findBuyerProfile(client, userId),
    latest_application: await findLatestApplication(client, userId),
  };
};
