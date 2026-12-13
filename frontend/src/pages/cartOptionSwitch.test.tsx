import { render, screen } from '@testing-library/react';
import { buildGuestCartOptionSwappedItems, CartOptionSummary, executeAuthenticatedOptionSwitch, previewCartOption } from './cartConversionPanels';
import { selectInStockCartOption } from '../utils/productOptions';

const source = { id: 1, productId: 12, quantity: 2, productName: 'Travel bowl', imageUrl: '', price: 25, selectedSpecs: '{"Size":"S"}' };
const target = { ...source, id: 2, selectedSpecs: '{"_variantSku":"L1","Size":"L"}', quantity: 3 };
const items = [source, target];
const specs = '{"Size":"L","_variantSku":"L1"}';
const params = { sourceItem: source, nextSelectedSpecs: specs, targetQuantity: 2, nextPrice: 30 };
const product = { id: 12, name: 'Travel bowl', imageUrl: '', description: '', price: 25, categoryId: 1, stock: 10 };
const groups = [{ name: 'Size', values: ['S', 'L'] }];

it.each([0, 1, 3, 4])('never drops a line or silently reduces quantities when only %i units are available', async availableStock => {
  const api = { updateSpecs: jest.fn(), removeItem: jest.fn(), getItems: jest.fn() };
  expect(() => buildGuestCartOptionSwappedItems({ ...params, previousGuestItems: items, availableStock })).toThrow();
  await expect(executeAuthenticatedOptionSwitch({ ...params, currentItems: items, api, availableStock })).rejects.toThrow();
  expect(api.removeItem).not.toHaveBeenCalled();
  expect(api.updateSpecs).not.toHaveBeenCalled();
  expect(items.map(item => item.quantity)).toEqual([2, 3]);
});

it('merges the full line into a matching variant even when JSON keys differ in order', async () => {
  const result = buildGuestCartOptionSwappedItems({ ...params, previousGuestItems: items, availableStock: 5 });
  expect(result).toMatchObject([{ id: 2, quantity: 5, price: 30 }]);
  const api = { updateSpecs: jest.fn().mockResolvedValue({ data: null }), getItems: jest.fn().mockResolvedValue({ data: result }) };
  await expect(executeAuthenticatedOptionSwitch({ ...params, currentItems: items, api, availableStock: 5 })).resolves.toEqual(result);
  expect(api.updateSpecs).toHaveBeenCalledWith(source.id, specs, 2);
  api.getItems.mockResolvedValueOnce({ data: null });
  await expect(executeAuthenticatedOptionSwitch({ ...params, currentItems: items, api })).rejects.toThrow('Missing cart snapshot');
});

it('does not resurrect a stale guest line or overwrite a quantity edited in another tab', () => {
  expect(() => buildGuestCartOptionSwappedItems({ ...params, previousGuestItems: [target] })).toThrow();
  expect(() => buildGuestCartOptionSwappedItems({ ...params, previousGuestItems: [{ ...source, quantity: 3 }] })).toThrow();
});

it('previews merged totals or capacity instead of showing a misleading unit total', () => {
  const preview = (stock: number) => {
    const variant = { sku: 'L1', options: { Size: 'L' }, price: 30, stock };
    return previewCartOption(items, source, product, groups, variant.options, [variant], variant);
  };
  const t = jest.fn((key: string) => key);
  const { rerender } = render(<CartOptionSummary preview={preview(5)} formatMoney={String} t={t} />);
  expect(screen.getByRole('status')).toHaveTextContent('150');
  expect(t).toHaveBeenCalledWith('pages.cart.optionMerge', { count: 3 });
  rerender(<CartOptionSummary preview={preview(4)} formatMoney={String} t={t} />);
  expect(screen.getByRole('status')).not.toHaveTextContent('150');
  expect(t).toHaveBeenCalledWith('pages.cart.optionCapacity', { limit: 4, quantity: 5 });
});

it('previews bundle totals and blocks switches to incomplete or withdrawn packs', () => {
  const pack = { ...source, selectedSpecs: '{"Size":"S","_purchaseMode":"bundle"}' };
  const variant = { sku: 'L1', options: { Size: 'L' }, price: 30, stock: 5 };
  const bundle = { enabled: true, price: 48, items: [{ name: 'Set', quantity: 2 }] };
  const preview = (enabled: boolean, stockUnits?: number) => previewCartOption([pack], pack,
    { ...product, bundle: { ...bundle, enabled, stockUnits } }, groups, variant.options, [variant], variant);
  expect(preview(true)).toMatchObject({ price: 48, stock: 2, insufficient: false });
  expect(preview(true, 3)).toMatchObject({ price: 48, stock: 1, insufficient: true });
  expect(preview(false)).toMatchObject({ stock: 0, insufficient: true });
});

it('allows crossing incompatible variant groups by clearing a sold-out combination', () => {
  const variants = [
    { options: { Size: 'S', Color: 'Red' }, price: 10, stock: 2 },
    { options: { Size: 'S', Color: 'Blue' }, price: 10, stock: 0 },
    { options: { Size: 'L', Color: 'Blue' }, price: 15, stock: 2 },
  ];
  expect(selectInStockCartOption([...groups, { name: 'Color', values: ['Red', 'Blue'] }], variants,
    variants[0].options, 'Color', 'Blue')).toEqual({ Color: 'Blue' });
});
