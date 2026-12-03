import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Form } from 'antd';
import { OrderTrackingMainPanels } from './orderTrackingPanels';
import { ProfileOrdersPanel } from './profileOrdersPanel';
import { copyTextWithFallback } from '../utils/clipboard';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import type { OrderCustomer } from '../types';

jest.mock('../api', () => ({
  createApiAbortController: () => new globalThis.AbortController(),
  orderApi: {
    fetchGuestReturnImageBlob: jest.fn(),
    fetchReturnImageBlob: jest.fn(),
  },
}));

jest.mock('../i18n', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key: string, params?: Record<string, string | number>) => (
      params ? `${key}:${JSON.stringify(params)}` : key
    ),
  }),
}));

jest.mock('../utils/clipboard', () => ({
  copyTextWithFallback: jest.fn(),
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

const mockTranslate = (key: string, params?: Record<string, string | number>) => {
  if (!params) return key;
  return `${key}:${JSON.stringify(params)}`;
};

const baseOrder: OrderCustomer = {
  id: 77,
  orderNo: 'SO-2026-0077',
  status: 'SHIPPED',
  totalAmount: 199,
  payAmount: 199,
  createdAt: '2026-12-01T10:00:00Z',
  carrier: 'Estafeta',
  trackingNumber: 'EST-88990011',
};

const OrderTrackingPanelsHarness: React.FC<{ order: OrderCustomer }> = ({ order }) => {
  const [form] = Form.useForm();
  return (
    <MemoryRouter>
      <OrderTrackingMainPanels
        t={mockTranslate}
        language="en"
        navigate={jest.fn()}
        form={form}
        formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => String(status || '')}
        getOrderStatusColor={() => 'blue'}
        orderTrackingItemName={(item) => item.productName || 'Item'}
        loading={false}
        paying={false}
        canceling={false}
        confirmingReceipt={false}
        reordering={false}
        returning={false}
        returnShipping={false}
        order={order}
        items={[]}
        lookupError={null}
        detailsRestricted={false}
        canShowFullTrackingDetails
        canOperateTrackedOrder={false}
        canUseGuestActions={false}
        canUseSignedInActions
        trackedEmail="pet@example.com"
        trackingStep={2}
        nextAction={null}
        assurancePlan={null}
        paymentReturnStatus={null}
        paymentReturnEmailGateVisible={false}
        paymentReturnEmailInputRef={{ current: null }}
        prefillNoticeVisible={false}
        setPrefillNoticeVisible={jest.fn()}
        dateLocale="en-US"
        trackActionLabel={(label) => label}
        trackedOrderLabel="SO-2026-0077"
        returnRequestOpen={false}
        setReturnRequestOpen={jest.fn()}
        returnShipmentOpen={false}
        setReturnShipmentOpen={jest.fn()}
        invoiceModalOpen={false}
        setInvoiceModalOpen={jest.fn()}
        returnReason=""
        setReturnReason={jest.fn()}
        returnTrackingNumber=""
        setReturnTrackingNumber={jest.fn()}
        returnReasonInputLabel="Reason"
        returnTrackingInputLabel="Return tracking"
        returnRequestActionLabel="Request return"
        returnShipmentActionLabel="Submit return tracking"
        rollbackConfirmOpen={false}
        setRollbackConfirmOpen={jest.fn()}
        receiptConfirmOpen={false}
        setReceiptConfirmOpen={jest.fn()}
        onFinish={jest.fn()}
        continuePayment={jest.fn()}
        cancelPendingPayment={jest.fn()}
        handleRollbackConfirm={jest.fn()}
        confirmReceipt={jest.fn()}
        confirmReceiptWithReview={jest.fn()}
        submitReturnRequest={jest.fn()}
        submitReturnTracking={jest.fn()}
        openPreShipmentCancelModal={jest.fn()}
        openEditShippingModal={jest.fn()}
        handleSyncOrderPayment={jest.fn()}
        restoreTrackedItemsToCart={jest.fn()}
        onReorderTrackedItems={jest.fn()}
        signInForOrder={jest.fn()}
        supportOpen={jest.fn()}
      />
    </MemoryRouter>
  );
};

describe('OrderTracking & ProfileOrders one-click copy controls', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (copyTextWithFallback as jest.Mock).mockResolvedValue(true);
  });

  it('copies order number and tracking number from OrderTracking summary', async () => {
    const { container } = render(<OrderTrackingPanelsHarness order={baseOrder} />);

    const orderCopyBtn = container.querySelector('[data-copy-control="order-tracking-order-no"]') as HTMLButtonElement;
    const trackingCopyBtn = container.querySelector('[data-copy-control="order-tracking-tracking-no"]') as HTMLButtonElement;
    expect(orderCopyBtn).toBeTruthy();
    expect(trackingCopyBtn).toBeTruthy();

    await act(async () => {
      fireEvent.click(orderCopyBtn);
    });

    await waitFor(() => {
      expect(copyTextWithFallback).toHaveBeenCalledWith('SO-2026-0077');
      expect(announceAccessibleMessage).toHaveBeenCalledWith('pages.orderTracking.orderNoCopied', 'success');
      expect(orderCopyBtn.getAttribute('data-copied')).toBe('true');
    });

    await act(async () => {
      fireEvent.click(trackingCopyBtn);
    });

    await waitFor(() => {
      expect(copyTextWithFallback).toHaveBeenCalledWith('EST-88990011');
      expect(announceAccessibleMessage).toHaveBeenCalledWith('pages.orderTracking.trackingNumberCopied', 'success');
      expect(trackingCopyBtn.getAttribute('data-copied')).toBe('true');
    });
  });

  it('announces copy error and omits tracking copy button when trackingNumber is missing', async () => {
    (copyTextWithFallback as jest.Mock).mockResolvedValueOnce(false);
    const { container } = render(
      <OrderTrackingPanelsHarness order={{ ...baseOrder, trackingNumber: null }} />,
    );

    expect(container.querySelector('[data-copy-control="order-tracking-tracking-no"]')).toBeNull();
    const orderCopyBtn = container.querySelector('[data-copy-control="order-tracking-order-no"]') as HTMLButtonElement;

    await act(async () => {
      fireEvent.click(orderCopyBtn);
    });

    await waitFor(() => {
      expect(announceAccessibleMessage).toHaveBeenCalledWith('pages.orderTracking.copyOrderNoFailed', 'error');
      expect(orderCopyBtn.getAttribute('data-copied')).toBe('false');
    });
  });

  it('copies order number and tracking number independently per card in ProfileOrdersPanel', async () => {
    const secondOrder: OrderCustomer = {
      ...baseOrder,
      id: 78,
      orderNo: 'SO-2026-0078',
      trackingNumber: 'DHL-556677',
    };

    const { container } = render(
      <MemoryRouter>
        <ProfileOrdersPanel
          afterSaleCount={0}
          afterSaleFocusText=""
          afterSaleStatuses={[]}
          confirmReceiptOrder={jest.fn()}
          dateLocale="en-US"
          fetchOrders={jest.fn()}
          filteredOrders={[baseOrder, secondOrder]}
          formatMoney={(value) => `$${Number(value || 0).toFixed(2)}`}
          formatOrderStatusLabel={(status) => String(status || '')}
          getOrderActionHint={() => ({ tone: 'info', title: 'On the way', text: 'Track shipment' })}
          getOrderStatusColor={() => 'blue'}
          handleBuyAgainOrder={jest.fn()}
          handleCancelOrder={jest.fn()}
          handleContinuePayment={jest.fn()}
          handleTrackShipment={jest.fn()}
          handleViewOrder={jest.fn()}
          isPaymentReturnIncomplete={false}
          isPaymentReturnSuccess={false}
          isReturnableOrder={() => false}
          language="en"
          navigate={jest.fn()}
          openProductDetail={jest.fn()}
          openPreShipmentCancelModal={jest.fn()}
          openEditShippingModal={jest.fn()}
          openReturnModal={jest.fn()}
          openSupport={jest.fn()}
          orderItemPreviewFailedByOrderId={{}}
          orderItemsByOrderId={{}}
          orderListContextLabel="All orders"
          orderSearchInputLabel="Search"
          orderSearchText=""
          orderStatusFilter="ALL"
          orderStatusTabs={[{ key: 'ALL', label: 'All' }]}
          orders={[baseOrder, secondOrder]}
          ordersTotal={2}
          hasMoreOrders={false}
          loadingMoreOrders={false}
          loadMoreOrders={jest.fn()}
          ordersLoadFailed={false}
          ordersStale={false}
          payingOrderId={null}
          paymentReturnOrderNo=""
          paymentReturnStatus={null}
          profileOrderItemName={(item) => item.productName || 'Item'}
          returnApprovedCount={0}
          returnableOrdersCount={0}
          setOrderSearchText={jest.fn()}
          setOrderStatusFilter={jest.fn()}
          setReturnShipmentOrder={jest.fn()}
          setReturnTrackingNumber={jest.fn()}
          t={mockTranslate}
        />
      </MemoryRouter>,
    );

    const firstOrderCopy = container.querySelector('[data-copy-control="profile-order-no-77"]') as HTMLButtonElement;
    const secondTrackingCopy = container.querySelector('[data-copy-control="profile-tracking-no-78"]') as HTMLButtonElement;

    await act(async () => {
      fireEvent.click(firstOrderCopy);
    });

    await waitFor(() => {
      expect(copyTextWithFallback).toHaveBeenCalledWith('SO-2026-0077');
      expect(announceAccessibleMessage).toHaveBeenCalledWith('pages.profile.orderNoCopied', 'success');
      expect(screen.getByText(/SO-2026-0077/)).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(secondTrackingCopy);
    });

    await waitFor(() => {
      expect(copyTextWithFallback).toHaveBeenCalledWith('DHL-556677');
      expect(announceAccessibleMessage).toHaveBeenCalledWith('pages.profile.trackingNumberCopied', 'success');
    });
  });
});
