/*
 * AI Cite Bridge – config.js
 * Distribution settings shared by the popup.
 *
 * CHECKOUT_URL is the Polar checkout link for the $19 one-time product; the
 * two Polar IDs are public identifiers used by the license API:
 *
 *   POLAR_ORGANIZATION_ID  – scopes a license key to our store (required)
 *   POLAR_BENEFIT_ID       – scopes it to this product's license keys
 *
 * Polar dashboard: https://polar.sh/dashboard/versoaside
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AiCiteBridge = root.AiCiteBridge || {};
    root.AiCiteBridge.config = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  return {
    PRODUCT_NAME: 'AI Cite Bridge Pro',
    PRICE_LABEL: '$19',
    CHECKOUT_URL: 'https://buy.polar.sh/polar_cl_QDmzDfGouN3X3ey1k7Te8wwT8xz9i23ncchPK22Q3nn',
    POLAR_ORGANIZATION_ID: '32ba2366-a5cc-41c8-8cba-e68fc25368ff',
    POLAR_BENEFIT_ID: '06cd3e5b-40a4-4cf7-b2a1-a68222e5f3b0'
  };
});
