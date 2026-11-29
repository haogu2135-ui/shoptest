import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { useProfileSessionData } from './useProfileSessionData';
import { addressApi, orderApi, petProfileApi, userApi } from '../api';
import type { OrderCustomer, OrderItemCustomer, PetProfile, UserAddress, UserProfile } from '../types';
import { AUTH_SESSION_CHANGED_EVENT } from '../utils/authEvents';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
  userApi: {
    getProfile: jest.fn(),
  },
  orderApi: {
    getMinePage: jest.fn(),
    getItems: jest.fn(),
    getMineByOrderNo: jest.fn(),
  },
  addressApi: {
    getByUser: jest.fn(),
  },
  petProfileApi: {
    getMine: jest.fn(),
  },
}));

jest.mock('../utils/accessibleMessage', () => ({
  announceAccessibleMessage: jest.fn(),
}));

type Snapshot = {
  authRequired: boolean;
  user: UserProfile | null;
  orders: OrderCustomer[];
  addresses: UserAddress[];
  petProfiles: PetProfile[];
};

const Harness: React.FC<{ onSnapshot: (snapshot: Snapshot) => void }> = ({ onSnapshot }) => {
  const [user, setUser] = React.useState<UserProfile | null>(null);
  const [orders, setOrders] = React.useState<OrderCustomer[]>([]);
  const [, setOrdersTotal] = React.useState(0);
  const [, setHasMoreOrders] = React.useState(false);
  const [, setLoadingMoreOrders] = React.useState(false);
  const [, setOrdersLoadFailed] = React.useState(false);
  const [, setOrdersInitialLoadComplete] = React.useState(false);
  const [, setOrderItemsByOrderId] = React.useState<Record<number, OrderItemCustomer[]>>({});
  const [, setOrderItemPreviewFailedByOrderId] = React.useState<Record<number, boolean>>({});
  const [addresses, setAddresses] = React.useState<UserAddress[]>([]);
  const [, setAddressesLoadFailed] = React.useState(false);
  const [petProfiles, setPetProfiles] = React.useState<PetProfile[]>([]);
  const [authRequired, setAuthRequired] = React.useState(false);
  const [, setLoading] = React.useState(false);
  const profileLocalizationRef = React.useRef({
    language: 'en' as const,
    t: (key: string) => key,
  });

  useProfileSessionData({
    profileLocalizationRef,
    setAddresses,
    setAddressesLoadFailed,
    setAuthRequired,
    setHasMoreOrders,
    setLoading,
    setLoadingMoreOrders,
    setOrderItemPreviewFailedByOrderId,
    setOrderItemsByOrderId,
    setOrders,
    setOrdersInitialLoadComplete,
    setOrdersLoadFailed,
    setOrdersTotal,
    setPetProfiles,
    setUser,
  });

  React.useEffect(() => {
    onSnapshot({ authRequired, user, orders, addresses, petProfiles });
  }, [addresses, authRequired, onSnapshot, orders, petProfiles, user]);

  return null;
};

describe('useProfileSessionData cross-tab auth session sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    (orderApi.getItems as jest.Mock).mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('clears loaded profile PII when token is removed via auth-session-changed or storage event', async () => {
    window.localStorage.setItem('token', 'token-user-1');
    window.localStorage.setItem('userId', '101');
    (userApi.getProfile as jest.Mock).mockResolvedValue({
      data: { id: 101, username: 'alice', email: 'alice@example.com', role: 'USER' },
    });
    (orderApi.getMinePage as jest.Mock).mockResolvedValue({
      data: { items: [{ id: 1, orderNo: 'SO-1', status: 'PAID', totalAmount: 99 }], total: 1, page: 0, size: 20, hasNext: false },
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({
      data: [{ id: 10, recipientName: 'Alice', phone: '5511112222', address: 'CDMX' }],
    });
    (petProfileApi.getMine as jest.Mock).mockResolvedValue({
      data: [{ id: 20, name: 'Milo', petType: 'DOG', size: 'MEDIUM' }],
    });

    let latest: Snapshot = { authRequired: false, user: null, orders: [], addresses: [], petProfiles: [] };
    render(<Harness onSnapshot={(snapshot) => { latest = snapshot; }} />);

    await waitFor(() => expect(latest.user?.username).toBe('alice'));
    expect(latest.orders).toHaveLength(1);
    expect(latest.addresses).toHaveLength(1);
    expect(latest.petProfiles).toHaveLength(1);
    expect(latest.authRequired).toBe(false);

    act(() => {
      window.localStorage.removeItem('token');
      window.dispatchEvent(new CustomEvent(AUTH_SESSION_CHANGED_EVENT));
    });

    await waitFor(() => expect(latest.authRequired).toBe(true));
    expect(latest.user).toBeNull();
    expect(latest.orders).toEqual([]);
    expect(latest.addresses).toEqual([]);
    expect(latest.petProfiles).toEqual([]);
  });

  it('clears prior user data and reloads when switching accounts via cross-tab storage event', async () => {
    window.localStorage.setItem('token', 'token-user-1');
    window.localStorage.setItem('userId', '101');
    (userApi.getProfile as jest.Mock)
      .mockResolvedValueOnce({ data: { id: 101, username: 'alice', email: 'alice@example.com', role: 'USER' } })
      .mockResolvedValueOnce({ data: { id: 202, username: 'bob', email: 'bob@example.com', role: 'USER' } });
    (orderApi.getMinePage as jest.Mock).mockResolvedValue({
      data: { items: [], total: 0, page: 0, size: 20, hasNext: false },
    });
    (addressApi.getByUser as jest.Mock).mockResolvedValue({ data: [] });
    (petProfileApi.getMine as jest.Mock).mockResolvedValue({ data: [] });

    let latest: Snapshot = { authRequired: false, user: null, orders: [], addresses: [], petProfiles: [] };
    render(<Harness onSnapshot={(snapshot) => { latest = snapshot; }} />);

    await waitFor(() => expect(latest.user?.username).toBe('alice'));

    act(() => {
      window.localStorage.setItem('token', 'token-user-2');
      window.localStorage.setItem('userId', '202');
      window.dispatchEvent(new StorageEvent('storage', { key: 'token', newValue: 'token-user-2' }));
    });

    await waitFor(() => expect(latest.user?.username).toBe('bob'));
    expect(userApi.getProfile).toHaveBeenCalledTimes(2);
  });

  it('ignores late profile, address and pet responses from the previous account', async () => {
    window.localStorage.setItem('token', 'token-user-1');
    window.localStorage.setItem('userId', '101');
    let resolveOldUser!: (value: unknown) => void;
    let resolveOldAddresses!: (value: unknown) => void;
    let resolveOldPets!: (value: unknown) => void;
    (userApi.getProfile as jest.Mock)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOldUser = resolve; }))
      .mockResolvedValueOnce({ data: { id: 202, username: 'bob' } });
    (addressApi.getByUser as jest.Mock)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOldAddresses = resolve; }))
      .mockResolvedValueOnce({ data: [{ id: 22, recipientName: 'Bob' }] });
    (petProfileApi.getMine as jest.Mock)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOldPets = resolve; }))
      .mockResolvedValueOnce({ data: [{ id: 32, name: 'Bob pet' }] });
    (orderApi.getMinePage as jest.Mock).mockResolvedValue({
      data: { items: [], total: 0, page: 0, size: 20, hasNext: false },
    });

    let latest: Snapshot = { authRequired: false, user: null, orders: [], addresses: [], petProfiles: [] };
    render(<Harness onSnapshot={(snapshot) => { latest = snapshot; }} />);
    await waitFor(() => expect(userApi.getProfile).toHaveBeenCalledTimes(1));

    act(() => {
      window.localStorage.setItem('token', 'token-user-2');
      window.localStorage.setItem('userId', '202');
      window.dispatchEvent(new StorageEvent('storage', { key: 'token', newValue: 'token-user-2' }));
    });
    await waitFor(() => expect(latest.user?.username).toBe('bob'));
    await waitFor(() => expect(latest.petProfiles[0]?.name).toBe('Bob pet'));

    await act(async () => {
      resolveOldUser({ data: { id: 101, username: 'alice' } });
      resolveOldAddresses({ data: [{ id: 11, recipientName: 'Alice' }] });
      resolveOldPets({ data: [{ id: 31, name: 'Alice pet' }] });
    });
    expect(latest.user?.username).toBe('bob');
    expect(latest.addresses.map((address) => address.recipientName)).toEqual(['Bob']);
    expect(latest.petProfiles.map((pet) => pet.name)).toEqual(['Bob pet']);
  });
});
