import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CartBulkReadinessPanel } from './cartOverviewPanels';

const t = (key: string, params?: Record<string, string | number>) => (
  params ? `${key}:${JSON.stringify(params)}` : key
);

describe('CartBulkReadinessPanel batch save for later', () => {
  it('renders and triggers saveSelectedForLater when items are selected', () => {
    const saveSelectedForLater = jest.fn();

    render(
      <MemoryRouter>
        <CartBulkReadinessPanel
          allSelected
          cartNextAction={{
            key: 'ready',
            tone: 'ready',
            title: 'Ready',
            text: 'Ready to checkout',
            label: 'Checkout',
            action: jest.fn(),
          }}
          cartNextActionLabel="Checkout"
          checkoutBlocked={false}
          clearUnavailableActionLabel="Clear unavailable"
          clearUnavailableItems={jest.fn()}
          deleteSelectedActionLabel="Delete selected"
          freeShippingGapTitle="Free shipping unlocked"
          freeShippingRemaining={0}
          freeShippingUnlocked
          giftUnlocked={false}
          hasStaleCartData={false}
          purchasableItemsCount={2}
          purchasableUnitCount={3}
          removeSelectedItems={jest.fn()}
          removingItemIds={[]}
          restoringSaved={false}
          saveSelectedForLater={saveSelectedForLater}
          selectReadyActionLabel="Select ready"
          selectedIds={[10, 20]}
          selectedPurchasableCount={2}
          selectedUnitCount={3}
          t={t}
          toggleAll={jest.fn()}
          unavailableItems={[]}
        />
      </MemoryRouter>,
    );

    const saveBtn = screen.getByRole('button', { name: 'pages.cart.saveSelectedForLater: 2' });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);
    expect(saveSelectedForLater).toHaveBeenCalledTimes(1);
  });
});
