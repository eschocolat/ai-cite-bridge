/*
 * AI Cite Bridge – config.js
 * Distribution settings shared by the popup.
 *
 * CHECKOUT_URL is the only value that needs to change when the Lemon Squeezy
 * product goes live. Replace the placeholder below with the checkout link
 * copied from Lemon Squeezy → Products → your product → Share → Checkout link.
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
    // TODO: paste the real Lemon Squeezy checkout URL here (one line).
    CHECKOUT_URL: 'https://YOUR-STORE.lemonsqueezy.com/checkout/buy/YOUR-CHECKOUT-ID'
  };
});
