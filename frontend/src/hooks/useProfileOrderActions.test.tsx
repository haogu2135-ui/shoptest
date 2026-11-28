import React, { useImperativeHandle, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Language } from '../i18n';
import type { OrderCustomer, OrderItemCustomer } from '../types';
import { ProfileOrdersPanel } from '../pages/profileOrdersPanel';
import { useProfileOrderActions } from './useProfileOrderActions';

const mockAddItem = jest.fn();
const mockGetByIds = jest.fn();
const mockGetOrderItems = jest.fn();
const mockCancel = jest.fn();
const mockConfirm = jest.fn();
const mockReturnOrder = jest.fn();
const mockSubmitReturnShipment = jest.fn();
const mockFetchOrders = jest.fn();
const mockAnnounce = jest.fn();
const mockDispatchDomEvent = jest.fn();
const mockReportError = jest.fn();

jest.mock('../api', () => ({
  cartApi: { addItem: (...args: unknown[]) => mockAddItem(...args) },
  orderApi: {
    cancel: (...args: unknown[]) => mockCancel(...args),
    confirm: (...args: unknown[]) => mockConfirm(...args),
    getItems: (...args: unknown[]) => mockGetOrderItems(...args),
    returnOrder: (...args: unknown[]) => mockReturnOrder(...args),
    submitReturnShipment: (...args: unknown[]) => mockSubmitReturnShipment(...args),
  },
  productApi: {
    getByIds: (...args: unknown[]) => mockGetByIds(...args),
  },
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: (...args: unknown[]) => mockAnnounce(...args),
}));

jest.mock('../utils/domEvents', () => ({
  dispatchDomEvent: (...args: unknown[]) => mockDispatchDomEvent(...args),
}));

jest.mock('../utils/nonBlockingError', () => ({
  reportNonBlockingError: (...args: unknown[]) => mockReportError(...args),
}));

type ProfileOrderActionParams = Parameters<typeof useProfileOrderActions>[0];
type ProfileOrderActions = ReturnType<typeof useProfileOrderActions>;

const setState = <T,>() => jest.fn() as unknown as Dispatch<SetStateAction<T>>;

const order: OrderCustomer = {
  id: 42,
  totalAmount: 25,
  status: 'SHIPPED',
};

const orderItems: OrderItemCustomer[] = [
  {
    id: 1,
    productId: 101,
    quantity: 1,
    price: 10,
    productName: 'First item',
    imageUrl: '/first.jpg',
  },
  {
    id: 2,
    productId: 102,
    quantity: 2,
    price: 5,
    productName: 'Second item',
    imageUrl: '/second.jpg',
  },
];

const createParams = (mountedRef: MutableRefObject<boolean>, overrides: Partial<ProfileOrderActionParams> = {}): ProfileOrderActionParams => ({
  fetchOrders: mockFetchOrders,
  language: 'en' as Language,
  mountedRef,
  navigate: jest.fn(),
  orderDetailRequestSeqRef: { current: 0 },
  orderItems,
  returnReason: 'The item arrived damaged',
  returnRequestOrder: order,
  returnShipmentOrder: order,
  returnTrackingNumber: 'TRACK123',
  setConfirmingReceipt: setState<boolean>(),
  setOrderDetailVisible: setState<boolean>(),
  setOrderItems: setState<OrderItemCustomer[]>(),
  setReceiptConfirmOrder: setState<OrderCustomer | null>(),
  setReordering: setState<boolean>(),
  setRequestingReturn: setState<boolean>(),
  setReturnReason: setState<string>(),
  setReturnRequestOrder: setState<OrderCustomer | null>(),
  setReturnShipmentOrder: setState<OrderCustomer | null>(),
  setReturnTrackingNumber: setState<string>(),
  setSelectedOrder: setState<OrderCustomer | null>(),
  setSelectedTrackingCarrierCode: setState<string | undefined>(),
  setSelectedTrackingNumber: setState<string>(),
  setSelectedTrackingOrderId: setState<number | undefined>(),
  setSubmittingReturnShipment: setState<boolean>(),
  setTrackingVisible: setState<boolean>(),
  t: (key: string) => key,
  ...overrides,
});

const ActionProbe = React.forwardRef<ProfileOrderActions, { params: ProfileOrderActionParams }>(({ params }, ref) => {
  const actions = useProfileOrderActions(params);
  useImperativeHandle(ref, () => actions, [actions]);
  return null;
});

const deferred = <T,>() => {
  let resolvePromise: (value: T | PromiseLike<T>) => void = () => undefined;
  let rejectPromise: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
};

describe('useProfileOrderActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('token', 'member-token');
    mockAddItem.mockResolvedValue({ data: {} });
    mockGetByIds.mockResolvedValue({
      data: [
        { id: 101, name: 'First item', price: 10, stock: 10, status: 'ACTIVE' },
        { id: 102, name: 'Second item', price: 5, stock: 10, status: 'ACTIVE' },
      ],
    });
    mockCancel.mockResolvedValue({ data: {} });
    mockConfirm.mockResolvedValue({ data: {} });
    mockReturnOrder.mockResolvedValue({ data: {} });
    mockSubmitReturnShipment.mockResolvedValue({ data: {} });
  });

  it('suppresses cancel feedback and refreshes after unmount while preserving the mutation', async () => {
    const pending = deferred<unknown>();
    mockCancel.mockReturnValueOnce(pending.promise);
    const mountedRef = { current: true };
    const ref = React.createRef<ProfileOrderActions>();
    const { unmount } = render(<ActionProbe ref={ref} params={createParams(mountedRef)} />);

    let action: Promise<void> | undefined;
    act(() => {
      action = ref.current?.handleCancelOrder(order.id);
    });
    mountedRef.current = false;
    pending.resolve({});
    await act(async () => {
      await action;
    });

    expect(mockCancel).toHaveBeenCalledWith(order.id);
    expect(mockAnnounce).not.toHaveBeenCalled();
    expect(mockFetchOrders).not.toHaveBeenCalled();
    unmount();
  });

  it('latches duplicate receipt confirmations and avoids post-unmount state cleanup', async () => {
    const pending = deferred<unknown>();
    mockConfirm.mockReturnValueOnce(pending.promise);
    const mountedRef = { current: true };
    const confirmingReceipt = jest.fn() as unknown as Dispatch<SetStateAction<boolean>>;
    const params = createParams(mountedRef, { setConfirmingReceipt: confirmingReceipt });
    const ref = React.createRef<ProfileOrderActions>();
    const { unmount } = render(<ActionProbe ref={ref} params={params} />);

    let firstAction: Promise<void> | undefined;
    act(() => {
      firstAction = ref.current?.handleConfirmReceipt(order.id);
      void ref.current?.handleConfirmReceipt(order.id);
    });
    mountedRef.current = false;
    pending.resolve({});
    await act(async () => {
      await firstAction;
    });

    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(confirmingReceipt).toHaveBeenCalledTimes(1);
    expect(mockAnnounce).not.toHaveBeenCalled();
    expect(mockFetchOrders).not.toHaveBeenCalled();
    unmount();
  });

  it('suppresses return and return-shipment feedback after unmount', async () => {
    const mountedRef = { current: true };
    const returnPending = deferred<unknown>();
    mockReturnOrder.mockReturnValueOnce(returnPending.promise);
    const ref = React.createRef<ProfileOrderActions>();
    const { unmount } = render(<ActionProbe ref={ref} params={createParams(mountedRef)} />);

    let returnAction: Promise<void> | undefined;
    act(() => {
      returnAction = ref.current?.handleReturnOrder();
    });
    mountedRef.current = false;
    returnPending.resolve({});
    await act(async () => {
      await returnAction;
    });

    expect(mockReturnOrder).toHaveBeenCalledWith(order.id, 'The item arrived damaged');
    expect(mockAnnounce).not.toHaveBeenCalled();
    expect(mockFetchOrders).not.toHaveBeenCalled();
    unmount();

    const nextMountedRef = { current: true };
    const shipmentPending = deferred<unknown>();
    mockSubmitReturnShipment.mockReturnValueOnce(shipmentPending.promise);
    const shipmentRef = React.createRef<ProfileOrderActions>();
    const { unmount: unmountShipment } = render(
      <ActionProbe ref={shipmentRef} params={createParams(nextMountedRef)} />,
    );
    let shipmentAction: Promise<void> | undefined;
    act(() => {
      shipmentAction = shipmentRef.current?.handleSubmitReturnShipment();
    });
    nextMountedRef.current = false;
    shipmentPending.resolve({});
    await act(async () => {
      await shipmentAction;
    });

    expect(mockSubmitReturnShipment).toHaveBeenCalledWith(order.id, 'TRACK123');
    expect(mockAnnounce).not.toHaveBeenCalled();
    expect(mockFetchOrders).not.toHaveBeenCalled();
    unmountShipment();
  });

  it('finishes all started reorder mutations after unmount without stale UI effects', async () => {
    const mountedRef = { current: true };
    mockAddItem.mockImplementationOnce(async () => {
      mountedRef.current = false;
      return { data: {} };
    });
    const ref = React.createRef<ProfileOrderActions>();
    const { unmount } = render(<ActionProbe ref={ref} params={createParams(mountedRef)} />);

    await act(async () => {
      await ref.current?.handleReorder();
    });

    expect(mockAddItem).toHaveBeenCalledTimes(2);
    expect(mockDispatchDomEvent).not.toHaveBeenCalled();
    expect(mockAnnounce).not.toHaveBeenCalled();
    unmount();
  });

  it('clamps reorder quantities to live product and variant stock and skips inactive items', async () => {
    const mountedRef = { current: true };
    mockGetByIds.mockResolvedValueOnce({
      data: [
        {
          id: 101,
          name: 'First item',
          price: 10,
          stock: 20,
          status: 'ACTIVE',
          variants: [{ sku: 'S-M', options: { Size: 'M' }, price: 10, stock: 2 }],
        },
        {
          id: 102,
          name: 'Second item',
          price: 5,
          stock: 0,
          status: 'INACTIVE',
        },
      ],
    });
    const ref = React.createRef<ProfileOrderActions>();
    const params = createParams(mountedRef, {
      orderItems: [
        { id: 1, productId: 101, quantity: 5, price: 10, productName: 'First item', imageUrl: '/first.jpg', selectedSpecs: '{"Size":"M"}' },
        { id: 2, productId: 102, quantity: 2, price: 5, productName: 'Second item', imageUrl: '/second.jpg' },
      ],
    });
    const { unmount } = render(<ActionProbe ref={ref} params={params} />);

    await act(async () => {
      await ref.current?.handleReorder();
    });

    expect(mockGetByIds).toHaveBeenCalledWith([101, 102], { bypassCache: true });
    expect(mockAddItem).toHaveBeenCalledTimes(1);
    expect(mockAddItem).toHaveBeenCalledWith(0, 101, 2, '{"Size":"M"}');
    expect(mockAnnounce).toHaveBeenCalledWith('pages.profile.reorderPartial', 'success');
    expect(mockDispatchDomEvent).toHaveBeenCalledWith('shop:cart-updated');
    unmount();
  });

  it('reorders directly from an order card via handleBuyAgainOrder and fetches items when not cached', async () => {
    const mountedRef = { current: true };
    const setReorderingOrderId = jest.fn() as unknown as Dispatch<SetStateAction<number | null>>;
    mockGetOrderItems.mockResolvedValueOnce({
      data: [{ id: 10, productId: 101, quantity: 2, price: 10, productName: 'First item' }],
    });
    const ref = React.createRef<ProfileOrderActions>();
    const { unmount } = render(
      <ActionProbe ref={ref} params={createParams(mountedRef, { setReorderingOrderId })} />,
    );

    await act(async () => {
      await ref.current?.handleBuyAgainOrder(order);
    });

    expect(mockGetOrderItems).toHaveBeenCalledWith(order.id);
    expect(mockAddItem).toHaveBeenCalledWith(0, 101, 2, undefined);
    expect(setReorderingOrderId).toHaveBeenCalledWith(order.id);
    expect(setReorderingOrderId).toHaveBeenLastCalledWith(null);
    expect(mockDispatchDomEvent).toHaveBeenCalledWith('shop:cart-updated');
    expect(mockDispatchDomEvent).toHaveBeenCalledWith('shop:open-cart');
    unmount();
  });

  it('renders Buy Again and Write Review CTAs on completed order cards in ProfileOrdersPanel', () => {
    const completedOrder: OrderCustomer = {
      id: 77,
      orderNo: 'SO-77',
      totalAmount: 49,
      status: 'COMPLETED',
    };
    const mockNavigate = jest.fn();
    const mockBuyAgain = jest.fn();

    render(
      <ProfileOrdersPanel
        afterSaleCount={0}
        afterSaleFocusText=""
        afterSaleStatuses={[]}
        confirmReceiptOrder={jest.fn()}
        dateLocale="en-US"
        fetchOrders={jest.fn()}
        filteredOrders={[completedOrder]}
        formatMoney={(amount) => `$${Number(amount || 0).toFixed(2)}`}
        formatOrderStatusLabel={(status) => String(status || '')}
        getOrderActionHint={() => ({ tone: 'done', title: 'Delivered', text: 'Order completed' })}
        getOrderStatusColor={() => 'green'}
        handleBuyAgainOrder={mockBuyAgain}
        handleCancelOrder={jest.fn()}
        handleContinuePayment={jest.fn()}
        handleTrackShipment={jest.fn()}
        handleViewOrder={jest.fn()}
        isPaymentReturnIncomplete={false}
        isPaymentReturnSuccess={false}
        isReturnableOrder={() => false}
        language="en"
        navigate={mockNavigate}
        openProductDetail={jest.fn()}
        openReturnModal={jest.fn()}
        openSupport={jest.fn()}
        orderItemPreviewFailedByOrderId={{}}
        orderItemsByOrderId={{ 77: [{ id: 1, productId: 505, quantity: 1, price: 49, productName: 'Orthopedic Bed', imageUrl: '' }] }}
        orderListContextLabel="Orders"
        orderSearchInputLabel="Search orders"
        orderSearchText=""
        orderStatusFilter="all"
        orderStatusTabs={[{ key: 'all', label: 'All' }]}
        orders={[completedOrder]}
        ordersLoadFailed={false}
        ordersStale={false}
        payingOrderId={null}
        paymentReturnOrderNo=""
        paymentReturnStatus=""
        profileOrderItemName={(item) => item.productName || `Product ${item.productId}`}
        reorderingOrderId={null}
        returnApprovedCount={0}
        returnableOrdersCount={0}
        setOrderSearchText={jest.fn()}
        setOrderStatusFilter={jest.fn()}
        setReturnShipmentOrder={jest.fn()}
        setReturnTrackingNumber={jest.fn()}
        t={(key) => key}
      />,
    );

    const writeReviewBtn = screen.getByRole('button', { name: 'pages.profile.writeReviewAria' });
    fireEvent.click(writeReviewBtn);
    expect(mockNavigate).toHaveBeenCalledWith('/products/505#reviews');

    const buyAgainBtn = screen.getByRole('button', { name: /pages\.profile\.buyAgain/i });
    fireEvent.click(buyAgainBtn);
    expect(mockBuyAgain).toHaveBeenCalledWith(completedOrder, [{ id: 1, productId: 505, quantity: 1, price: 49, productName: 'Orthopedic Bed', imageUrl: '' }]);
  });
});
