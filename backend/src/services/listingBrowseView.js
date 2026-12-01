// How a live listing is shown to other users.
import { publicImageUrl } from './uploadService.js';

// FR-7b, FR-7c: the client shows "Price negotiable" and labels the grade as the farmer's own.
const presentOffer = (listing) => ({
  ...listing,
  price_negotiable: listing.asking_price === null,
  grade_source: 'farmer',
});

export const presentListingCard = ({ cover_storage_key: coverKey, ...listing }) => ({
  ...presentOffer(listing),
  cover_photo_url: coverKey ? publicImageUrl(coverKey) : null,
});

// FR-7e: only a buyer may chat or order; a general user is told how to become one. The endpoints
// enforce this themselves; these fields only tell the client what to show.
const actionsFor = (user) => ({
  allowed_actions:
    user.role === 'buyer' && user.account_status === 'active' ? ['chat', 'order'] : [],
  apply_hint: user.role === 'general_user' ? 'APPLY_AS_BUYER' : null,
});

export const presentListingPage = (listing, user) => {
  const {
    farmer_id: farmerId,
    farmer_name: name,
    farmer_verified: verified,
    farmer_district_name_bn: districtBn,
    farmer_district_name_en: districtEn,
    farmer_upazila_name_bn: upazilaBn,
    farmer_upazila_name_en: upazilaEn,
    photos,
    ...rest
  } = listing;
  return {
    ...presentOffer(rest),
    photos: photos.map(({ storage_key: storageKey, ...photo }) => ({
      ...photo,
      url: publicImageUrl(storageKey),
    })),
    farmer: {
      id: farmerId,
      full_name: name,
      verified,
      district_name_bn: districtBn,
      district_name_en: districtEn,
      upazila_name_bn: upazilaBn,
      upazila_name_en: upazilaEn,
    },
    ...actionsFor(user),
  };
};
