import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { OrderCustomer, OrderItemCustomer, UserProfile } from '../types';
import { ProfileInfoPanel } from './profileInfoPanel';
import { ProfileOrderDetailModal } from './profileOrderDetailModal';
import { ProfileOrdersPanel } from './profileOrdersPanel';
import { ProfileMyQuestionsPanel } from './profileActivityPanel';
import { ProfileReturnModals } from './profileReturnModals';
import ShopUpload from '../components/ShopUpload';

const mockClearStoredAuthSession = jest.fn();
const mockDeactivateAccount = jest.fn();
const mockFetchReturnImageBlob = jest.fn();
const mockAnnounce = jest.fn();

jest.mock('../api', () => ({
  clearStoredAuthSession: (...args: unknown[]) => mockClearStoredAuthSession(...args),
  userApi: {
    deactivateAccount: (...args: unknown[]) => mockDeactivateAccount(...args),
    exportMyData: jest.fn(),
    sendEmailLoginCode: jest.fn(),
  },
  orderApi: {
    fetchReturnImageBlob: (...args: unknown[]) => mockFetchReturnImageBlob(...args),
    fetchGuestReturnImageBlob: jest.fn(),
  },
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: (...args: unknown[]) => mockAnnounce(...args),
}));

const translate = (key: string, params?: Record<string, string | number>) => {
  if (!params) return key;
  return Object.entries(params).reduce(
    (acc, [paramKey, value]) => acc.replace(`{${paramKey}}`, String(value)),
    key === 'pages.profile.returnQtyAria' ? 'Return quantity for {name}' : key,
  );
};

describe('Profile post-purchase Round 3 fixes', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    let seq = 0;
    URL.createObjectURL = jest.fn(() => `blob:test-preview-${++seq}`);
    URL.revokeObjectURL = jest.fn();
    mockDeactivateAccount.mockResolvedValue({ data: {} });
    mockFetchReturnImageBlob.mockResolvedValue({
      data: new Blob(['jpeg-bytes'], { type: 'image/jpeg' }),
    });
  });

  afterAll(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('calls clearStoredAuthSession on account deactivation in ProfileInfoPanel', async () => {
    const navigate = jest.fn();
    const user: UserProfile = {
      id: 7,
      username: 'petlover',
      email: 'pet@example.com',
      phone: '5551234567',
      role: 'USER',
    };

    render(
      <ProfileInfoPanel
        accountHealthScore={100}
        addresses={[]}
        defaultAddressReady={false}
        navigate={navigate}
        openEditModal={jest.fn()}
        petProfiles={[]}
        setPasswordModalVisible={jest.fn()}
        t={translate}
        user={user}
      />,
    );

    const trigger = document.querySelector('[data-profile-deactivate-trigger="true"]') as HTMLButtonElement;
    fireEvent.click(trigger);

    const passwordInput = screen.getByLabelText('pages.profile.deactivatePasswordPlaceholder');
    fireEvent.change(passwordInput, { target: { value: 'SecretPass123!' } });

    const confirmBtn = document.querySelector('[data-profile-deactivate-confirm="true"]') as HTMLButtonElement;
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(mockDeactivateAccount).toHaveBeenCalledTimes(1));
    expect(mockClearStoredAuthSession).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/login', { replace: true });
  });

  it('renders persisted returnImageUrls via ReturnEvidenceImage blob fetch and shows returnRejectionReason in ProfileOrderDetailModal', async () => {
    const order: OrderCustomer = {
      id: 55,
      orderNo: 'SO-55',
      totalAmount: 199,
      status: 'COMPLETED',
      returnRejectionReason: 'Returned outside condition window',
      returnImageUrls: ['/api/orders/55/return-images/evidence-1.jpg'],
    };

    const { unmount } = render(
      <ProfileOrderDetailModal
        dateLocale="en-US"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => String(status || '')}
        getOrderStatusColor={() => 'green'}
        handleReorder={jest.fn()}
        handleTrackShipment={jest.fn()}
        language="en"
        openProductDetail={jest.fn()}
        orderDetailVisible
        orderItems={[]}
        profileOrderItemName={(item) => item.productName || `#${item.productId}`}
        reorderSelectedOrderActionLabel="Reorder"
        reordering={false}
        selectedOrder={order}
        selectedOrderTrackActionLabel="Track"
        setOrderDetailVisible={jest.fn()}
        t={translate}
      />,
    );

    expect(screen.getByText('Returned outside condition window')).toBeInTheDocument();
    await waitFor(() => expect(mockFetchReturnImageBlob).toHaveBeenCalledWith(
      '/api/orders/55/return-images/evidence-1.jpg',
      expect.any(Object),
    ));
    const renderedImg = await screen.findByAltText('pages.orderTracking.returnEvidencePhotos 1');
    expect(renderedImg).toHaveAttribute('src', 'blob:test-preview-1');

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-preview-1');
  });

  it('uses local ObjectURL previews without webp accept, enforces upload/submit guards, resets on close, and sets qty aria-label in ProfileReturnModals', async () => {
    const returnOrder: OrderCustomer = {
      id: 91,
      orderNo: 'SO-91',
      totalAmount: 120,
      status: 'COMPLETED',
    };
    const items: OrderItemCustomer[] = [
      { id: 10, productId: 501, quantity: 3, price: 40, productName: 'Deluxe Cat Tree', imageUrl: '/cat-tree.jpg' },
    ];
    const onCloseCapture = jest.fn();

    const Harness: React.FC<{ uploading?: boolean; requesting?: boolean; shipping?: boolean }> = ({
      uploading = false,
      requesting = false,
      shipping = false,
    }) => {
      const [openOrder, setOpenOrder] = useState<OrderCustomer | null>(returnOrder);
      const [reason, setReason] = useState('Item arrived with broken base');
      const [imageUrls, setImageUrls] = useState<string[]>([]);
      const [quantities, setQuantities] = useState<Record<number, number>>({ 10: 2 });
      const shipmentCloseSpy = jest.fn();

      return (
        <ProfileReturnModals
          dateLocale="en-US"
          formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
          handleRemoveReturnImage={(url) => setImageUrls((prev) => prev.filter((item) => item !== url))}
          handleReturnOrder={jest.fn()}
          handleSubmitReturnShipment={jest.fn()}
          handleUploadReturnImage={async () => {
            setImageUrls((prev) => [...prev, '/api/orders/return-images/temp-123.jpg']);
            return ShopUpload.LIST_IGNORE;
          }}
          requestingReturn={requesting}
          returnImageUrls={imageUrls}
          returnOrderItems={items}
          returnReason={reason}
          returnReasonInputLabel="Return reason"
          returnRequestOrder={openOrder}
          returnShipmentOrder={shipping ? returnOrder : null}
          returnTrackingInputLabel="Return tracking"
          returnTrackingNumber="RET-12345"
          selectedReturnQuantities={quantities}
          setReturnReason={setReason}
          setReturnRequestOrder={(next) => {
            onCloseCapture(next);
            setOpenOrder(next);
          }}
          setReturnShipmentOrder={shipmentCloseSpy}
          setReturnTrackingNumber={jest.fn()}
          setSelectedReturnQuantities={setQuantities}
          setTrackingVisible={jest.fn()}
          submitReturnRequestActionLabel="Submit Return"
          submitReturnShipmentActionLabel="Submit Shipment"
          submittingReturnShipment={shipping}
          t={translate}
          trackingVisible={false}
          uploadingReturnImage={uploading}
        />
      );
    };

    const { rerender, unmount } = render(<Harness uploading={false} />);

    // Verify accept excludes image/webp
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    expect(fileInput.getAttribute('accept')).toBe('image/jpeg,image/png,image/gif');

    // Verify item quantity input aria-label
    const qtyInput = screen.getByLabelText('Return quantity for Deluxe Cat Tree') as HTMLInputElement;
    expect(qtyInput.value).toBe('2');

    // Upload a file -> uses local ObjectURL preview instead of unattached server URL
    const file = new File(['photo'], 'damage.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    const previewImg = await screen.findByAltText('pages.orderTracking.returnEvidencePhotos 1');
    expect(previewImg).toHaveAttribute('src', 'blob:test-preview-1');
    expect(mockFetchReturnImageBlob).not.toHaveBeenCalled();

    // While uploading, OK button is disabled and closing is blocked
    rerender(<Harness uploading />);
    const submitBtn = screen.getByRole('button', { name: 'Submit Return' });
    expect(submitBtn).toBeDisabled();
    const cancelBtn = screen.getByRole('button', { name: 'common.cancel: Submit Return' });
    expect(cancelBtn).toBeDisabled();
    fireEvent.click(cancelBtn);
    expect(onCloseCapture).not.toHaveBeenCalled();

    // When idle again, closing revokes preview URL and clears state
    rerender(<Harness uploading={false} />);
    const closeCancelBtn = screen.getByRole('button', { name: 'common.cancel: Submit Return' });
    fireEvent.click(closeCancelBtn);
    expect(onCloseCapture).toHaveBeenCalledWith(null);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-preview-1');

    // Shipment modal blocks closing while submittingReturnShipment is true
    rerender(<Harness shipping />);
    const cancelShipBtn = screen.getByRole('button', { name: 'common.cancel: Submit Shipment' });
    expect(cancelShipBtn).toBeDisabled();
    unmount();
  });

  it('exposes per-item Write Review links for multi-item completed orders in ProfileOrderDetailModal and hides them for unpaid orders', () => {
    const multiItems: OrderItemCustomer[] = [
      { id: 1, productId: 101, quantity: 1, price: 45, productName: 'Plush Dog Toy', imageUrl: '/toy.jpg' },
      { id: 2, productId: 202, quantity: 2, price: 60, productName: 'Cozy Cat Bed', imageUrl: '/bed.jpg' },
    ];
    const completedOrder: OrderCustomer = {
      id: 77,
      orderNo: 'SO-77',
      totalAmount: 165,
      status: 'COMPLETED',
    };

    const { rerender, unmount } = render(
      <ProfileOrderDetailModal
        dateLocale="en-US"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => String(status || '')}
        getOrderStatusColor={() => 'green'}
        handleReorder={jest.fn()}
        handleTrackShipment={jest.fn()}
        language="en"
        openProductDetail={jest.fn()}
        orderDetailVisible
        orderItems={multiItems}
        profileOrderItemName={(item) => item.productName || `#${item.productId}`}
        reorderSelectedOrderActionLabel="Reorder"
        reordering={false}
        selectedOrder={completedOrder}
        selectedOrderTrackActionLabel="Track"
        setOrderDetailVisible={jest.fn()}
        t={translate}
      />,
    );

    const firstReviewLink = document.querySelector('[data-profile-item-review-link="101"]') as HTMLAnchorElement | null;
    const secondReviewLink = document.querySelector('[data-profile-item-review-link="202"]') as HTMLAnchorElement | null;
    expect(firstReviewLink).not.toBeNull();
    expect(secondReviewLink).not.toBeNull();
    expect(firstReviewLink?.getAttribute('href')).toBe('/products/101#reviews');
    expect(secondReviewLink?.getAttribute('href')).toBe('/products/202#reviews');

    rerender(
      <ProfileOrderDetailModal
        dateLocale="en-US"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => String(status || '')}
        getOrderStatusColor={() => 'orange'}
        handleReorder={jest.fn()}
        handleTrackShipment={jest.fn()}
        language="en"
        openProductDetail={jest.fn()}
        orderDetailVisible
        orderItems={multiItems}
        profileOrderItemName={(item) => item.productName || `#${item.productId}`}
        reorderSelectedOrderActionLabel="Reorder"
        reordering={false}
        selectedOrder={{ ...completedOrder, status: 'PENDING_PAYMENT' }}
        selectedOrderTrackActionLabel="Track"
        setOrderDetailVisible={jest.fn()}
        t={translate}
      />,
    );

    expect(document.querySelector('[data-profile-item-review-link="101"]')).toBeNull();
    expect(document.querySelector('[data-profile-item-review-link="202"]')).toBeNull();
    unmount();
  });

  it('renders a 4-step accessible fulfillment stepper on active ProfileOrdersPanel cards and omits it on cancelled orders', () => {
    const orders: OrderCustomer[] = [
      { id: 1, orderNo: 'SO-1', totalAmount: 99, status: 'SHIPPED', createdAt: '2026-12-01T10:00:00Z' },
      { id: 2, orderNo: 'SO-2', totalAmount: 80, status: 'CANCELLED', createdAt: '2026-12-01T10:00:00Z' },
    ];

    const { container, unmount } = render(
      <ProfileOrdersPanel
        afterSaleCount={0}
        afterSaleFocusText="None"
        afterSaleStatuses={[]}
        confirmReceiptOrder={jest.fn()}
        dateLocale="en-US"
        fetchOrders={jest.fn()}
        filteredOrders={orders}
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => String(status || '')}
        getOrderActionHint={() => ({ title: 'Next', text: 'Track package', tone: 'ship' })}
        getOrderStatusColor={() => 'blue'}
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
        openReturnModal={jest.fn()}
        openSupport={jest.fn()}
        orderItemPreviewFailedByOrderId={{}}
        orderItemsByOrderId={{}}
        orderListContextLabel="Orders"
        orderSearchInputLabel="Search"
        orderSearchText=""
        orderStatusFilter="all"
        orderStatusTabs={[{ key: 'all', label: 'All' }]}
        orders={orders}
        ordersLoadFailed={false}
        ordersStale={false}
        payingOrderId={null}
        paymentReturnOrderNo=""
        paymentReturnStatus=""
        profileOrderItemName={(item) => item.productName || `#${item.productId}`}
        returnApprovedCount={0}
        returnableOrdersCount={0}
        setOrderSearchText={jest.fn()}
        setOrderStatusFilter={jest.fn()}
        setReturnShipmentOrder={jest.fn()}
        setReturnTrackingNumber={jest.fn()}
        t={translate}
      />,
    );

    const shippedStepper = container.querySelector('[data-profile-order-stepper="SHIPPED"]');
    expect(shippedStepper).not.toBeNull();
    const steps = shippedStepper?.querySelectorAll('li') || [];
    expect(steps).toHaveLength(4);
    expect(steps[0]).toHaveAttribute('data-step-state', 'done');
    expect(steps[1]).toHaveAttribute('data-step-state', 'done');
    expect(steps[2]).toHaveAttribute('aria-current', 'step');
    expect(steps[2]).toHaveAttribute('data-step-state', 'current');
    expect(steps[3]).toHaveAttribute('data-step-state', 'upcoming');
    expect(container.querySelector('[data-profile-order-stepper="CANCELLED"]')).toBeNull();
    unmount();
  });

  it('enables card-level Write a review button for both DELIVERED and COMPLETED orders in ProfileOrdersPanel', () => {
    const navigate = jest.fn();
    const orders: OrderCustomer[] = [
      { id: 10, orderNo: 'SO-10', totalAmount: 99, status: 'DELIVERED', createdAt: '2026-12-01T10:00:00Z' },
      { id: 11, orderNo: 'SO-11', totalAmount: 85, status: 'COMPLETED', createdAt: '2026-12-01T10:00:00Z' },
      { id: 12, orderNo: 'SO-12', totalAmount: 70, status: 'SHIPPED', createdAt: '2026-12-01T10:00:00Z' },
    ];
    const itemsByOrderId: Record<number, OrderItemCustomer[]> = {
      10: [{ id: 100, productId: 301, quantity: 1, price: 99, productName: 'Delivered Harness', imageUrl: '/harness.jpg' }],
      11: [{ id: 101, productId: 302, quantity: 1, price: 85, productName: 'Completed Collar', imageUrl: '/collar.jpg' }],
      12: [{ id: 102, productId: 303, quantity: 1, price: 70, productName: 'Shipped Leash', imageUrl: '/leash.jpg' }],
    };

    const { container, unmount } = render(
      <ProfileOrdersPanel
        afterSaleCount={0}
        afterSaleFocusText="None"
        afterSaleStatuses={[]}
        confirmReceiptOrder={jest.fn()}
        dateLocale="en-US"
        fetchOrders={jest.fn()}
        filteredOrders={orders}
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => String(status || '')}
        getOrderActionHint={() => ({ title: 'Next', text: 'Details', tone: 'ship' })}
        getOrderStatusColor={() => 'green'}
        handleCancelOrder={jest.fn()}
        handleContinuePayment={jest.fn()}
        handleTrackShipment={jest.fn()}
        handleViewOrder={jest.fn()}
        isPaymentReturnIncomplete={false}
        isPaymentReturnSuccess={false}
        isReturnableOrder={() => false}
        language="en"
        navigate={navigate}
        openProductDetail={jest.fn()}
        openReturnModal={jest.fn()}
        openSupport={jest.fn()}
        orderItemPreviewFailedByOrderId={{}}
        orderItemsByOrderId={itemsByOrderId}
        orderListContextLabel="Orders"
        orderSearchInputLabel="Search"
        orderSearchText=""
        orderStatusFilter="all"
        orderStatusTabs={[{ key: 'all', label: 'All' }]}
        orders={orders}
        ordersLoadFailed={false}
        ordersStale={false}
        payingOrderId={null}
        paymentReturnOrderNo=""
        paymentReturnStatus=""
        profileOrderItemName={(item) => item.productName || `#${item.productId}`}
        returnApprovedCount={0}
        returnableOrdersCount={0}
        setOrderSearchText={jest.fn()}
        setOrderStatusFilter={jest.fn()}
        setReturnShipmentOrder={jest.fn()}
        setReturnTrackingNumber={jest.fn()}
        t={translate}
      />,
    );

    const reviewButtons = Array.from(container.querySelectorAll('.profile-order-card__reviewBtn'));
    expect(reviewButtons).toHaveLength(2);
    fireEvent.click(reviewButtons[0]);
    expect(navigate).toHaveBeenCalledWith('/products/301#reviews');
    fireEvent.click(reviewButtons[1]);
    expect(navigate).toHaveBeenCalledWith('/products/302#reviews');
    unmount();
  });

  it('renders live return preview summary and degrades gracefully when preview is unavailable in ProfileReturnModals', () => {
    const returnOrder: OrderCustomer = {
      id: 92,
      orderNo: 'SO-92',
      totalAmount: 200,
      status: 'DELIVERED',
    };

    const { rerender, unmount } = render(
      <ProfileReturnModals
        dateLocale="en-US"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        handleReturnOrder={jest.fn()}
        handleSubmitReturnShipment={jest.fn()}
        requestingReturn={false}
        returnPreview={{
          estimatedRefundAmount: 140,
          remainingRefundable: 60,
          isFullReturn: false,
          withinReturnWindow: false,
          returnDeadline: '2026-12-01T00:00:00Z',
          willReleaseCoupon: true,
          estimatedLoyaltyClawbackPoints: 25,
          lineBreakdown: [],
        }}
        returnPreviewLoading={false}
        returnPreviewUnavailable={false}
        returnReason="Item arrived damaged"
        returnReasonInputLabel="Return reason"
        returnRequestOrder={returnOrder}
        returnShipmentOrder={null}
        returnTrackingInputLabel="Return tracking"
        returnTrackingNumber=""
        setReturnReason={jest.fn()}
        setReturnRequestOrder={jest.fn()}
        setReturnShipmentOrder={jest.fn()}
        setReturnTrackingNumber={jest.fn()}
        setTrackingVisible={jest.fn()}
        submitReturnRequestActionLabel="Submit Return"
        submitReturnShipmentActionLabel="Submit Shipment"
        submittingReturnShipment={false}
        t={translate}
        trackingVisible={false}
      />,
    );

    const previewBox = document.querySelector('[data-profile-return-preview="true"]');
    expect(previewBox).not.toBeNull();
    expect(document.querySelector('[data-return-preview-estimated="true"]')).toHaveTextContent('$140.00');
    expect(document.querySelector('[data-return-preview-remaining="true"]')).toHaveTextContent('$60.00');
    expect(document.querySelector('[data-return-preview-coupon-released="true"]')).toBeTruthy();
    expect(document.querySelector('[data-return-preview-points-clawback="true"]')).toBeTruthy();
    expect(document.querySelector('[data-return-preview-window-closed="true"]')).toBeTruthy();

    rerender(
      <ProfileReturnModals
        dateLocale="en-US"
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        handleReturnOrder={jest.fn()}
        handleSubmitReturnShipment={jest.fn()}
        requestingReturn={false}
        returnPreview={null}
        returnPreviewLoading={false}
        returnPreviewUnavailable
        returnReason="Item arrived damaged"
        returnReasonInputLabel="Return reason"
        returnRequestOrder={returnOrder}
        returnShipmentOrder={null}
        returnTrackingInputLabel="Return tracking"
        returnTrackingNumber=""
        setReturnReason={jest.fn()}
        setReturnRequestOrder={jest.fn()}
        setReturnShipmentOrder={jest.fn()}
        setReturnTrackingNumber={jest.fn()}
        setTrackingVisible={jest.fn()}
        submitReturnRequestActionLabel="Submit Return"
        submitReturnShipmentActionLabel="Submit Shipment"
        submittingReturnShipment={false}
        t={translate}
        trackingVisible={false}
      />,
    );

    expect(document.querySelector('[data-return-preview-unavailable="true"]')).toHaveTextContent('pages.profile.returnPreviewUnavailable');
    expect(screen.getByRole('button', { name: 'Submit Return' })).not.toBeDisabled();
    unmount();
  });

  it('allows editing unanswered questions and withdrawing customer questions while hiding Edit on answered questions', async () => {
    const onDeleteQuestion = jest.fn().mockResolvedValue(undefined);
    const onUpdateQuestion = jest.fn().mockResolvedValue(true);
    const openProductDetail = jest.fn();
    const navigate = jest.fn();

    render(
      <ProfileMyQuestionsPanel
        myQuestions={[
          {
            id: 701,
            productId: 12,
            productName: 'Senior Cat Kibble',
            question: 'Is this grain freee?',
            answer: null,
            createdAt: '2026-12-04T10:00:00Z',
          },
          {
            id: 702,
            productId: 15,
            productName: 'Automatic Feeder',
            question: 'Does it support 5GHz Wi-Fi?',
            answer: 'It connects on 2.4GHz Wi-Fi.',
            answeredAt: '2026-12-04T12:00:00Z',
            createdAt: '2026-12-04T09:00:00Z',
          },
        ]}
        myQuestionsLoading={false}
        myQuestionsLoadFailed={false}
        myQuestionsPage={0}
        myQuestionsTotalPages={1}
        myQuestionsTotal={2}
        dateLocale="en-US"
        fetchMyQuestions={jest.fn()}
        onDeleteQuestion={onDeleteQuestion}
        onUpdateQuestion={onUpdateQuestion}
        openProductDetail={openProductDetail}
        navigate={navigate}
        t={translate}
      />,
    );

    expect(screen.getByRole('button', { name: 'common.edit: Is this grain freee?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'common.edit: Does it support 5GHz Wi-Fi?' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common.edit: Is this grain freee?' }));
    const editor = await screen.findByLabelText('pages.profile.editQuestionLabel');
    fireEvent.change(editor, { target: { value: 'Is this recipe grain free?' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));

    await waitFor(() => {
      expect(onUpdateQuestion).toHaveBeenCalledWith(701, 'Is this recipe grain free?');
    });

    const withdrawBtn = await screen.findByRole('button', { name: 'pages.profile.questionWithdraw: Is this grain freee?' });
    fireEvent.click(withdrawBtn);
    const confirmBtn = await screen.findByRole('button', { name: 'common.confirm' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(onDeleteQuestion).toHaveBeenCalledWith(701);
    });
  });
});
