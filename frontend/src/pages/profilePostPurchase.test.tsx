import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { OrderCustomer, OrderItemCustomer, UserProfile } from '../types';
import { ProfileInfoPanel } from './profileInfoPanel';
import { ProfileOrderDetailModal } from './profileOrderDetailModal';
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
});
