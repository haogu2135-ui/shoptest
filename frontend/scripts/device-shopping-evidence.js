const SHOPPING_STEPS = {
  browse: 'Open a product and verify its price and availability.',
  cart: 'Choose a variant or bundle, add it to the cart and check the line total.',
  checkout: 'Submit one sandbox order and match its total to checkout.',
  paymentReturn: 'Return from sandbox payment to the app and verify the same order is paid exactly once.',
};

function hasShoppingEvidence(shopping, installedAt, now = Date.now()) {
  if (shopping?.method !== 'OPERATOR_CONFIRMED' || !Number.isFinite(installedAt)) return false;
  let previous = installedAt;
  for (const step of Object.keys(SHOPPING_STEPS)) {
    const value = shopping.steps?.[step];
    const time = Date.parse(value);
    if (typeof value !== 'string' || !Number.isFinite(time) || time <= previous || time > now) return false;
    previous = time;
  }
  return true;
}

module.exports = { SHOPPING_STEPS, hasShoppingEvidence };
