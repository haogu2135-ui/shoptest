import fs from 'fs';
import path from 'path';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../i18n';
import ShopModal from './ShopModal';
import ShopMultiSelect from './ShopMultiSelect';

const cssSource = fs.readFileSync(path.resolve(__dirname, 'ShopMultiSelect.css'), 'utf8');

describe('ShopMultiSelect', () => {
  it('toggles multiple options and emits string arrays', () => {
    const onChange = jest.fn();
    render(
      <ShopMultiSelect
        ariaLabel="Users"
        open
        value={['1']}
        options={[
          { value: '1', label: 'Ada (#1)' },
          { value: '2', label: 'Bob (#2)' },
        ]}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('option', { name: 'Bob (#2)' }));
    expect(onChange).toHaveBeenCalledWith(['1', '2']);
    fireEvent.click(screen.getByRole('option', { name: 'Ada (#1)' }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('supports tags mode by adding free-form values on Enter', () => {
    const onChange = jest.fn();
    render(
      <ShopMultiSelect
        ariaLabel="Tags"
        mode="tags"
        open
        showSearch
        searchPlaceholder="Add tag"
        value={['hot']}
        options={[
          { value: 'hot', label: 'Hot' },
          { value: 'new', label: 'New' },
        ]}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByRole('searchbox', { name: 'Add tag' }), { target: { value: 'custom' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Add tag' }), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(['hot', 'custom']);
  });

  it('calls onSearch for remote lookups when filterOption is false', () => {
    const onSearch = jest.fn();
    render(
      <ShopMultiSelect
        ariaLabel="Remote users"
        open
        showSearch
        filterOption={false}
        searchPlaceholder="Find user"
        options={[{ value: '9', label: 'Zed (#9)' }]}
        onSearch={onSearch}
      />,
    );
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find user' }), { target: { value: 'zed' } });
    expect(onSearch).toHaveBeenCalledWith('zed');
  });

  it('keeps selected chips on commercial touch targets', () => {
    expect(cssSource).toMatch(/\.shop-multi-select__chip\s*\{[^}]*min-height:\s*44px/);
    expect(cssSource).not.toMatch(/\.shop-multi-select__chip\s*\{[^}]*min-height:\s*(?:3[0-9]|4[0-3])px/);
  });

  it('supports keyboard option navigation and de-duplicates options', () => {
    const onChange = jest.fn();
    render(
      <ShopMultiSelect
        ariaLabel="Users"
        open
        options={[
          { value: '1', label: 'Ada' },
          { value: '1', label: 'Duplicate Ada' },
          { value: '2', label: 'Bob' },
        ]}
        onChange={onChange}
      />,
    );
    expect(screen.getAllByRole('option')).toHaveLength(2);
    const listbox = screen.getByRole('listbox', { name: 'Users' });
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    fireEvent.keyDown(listbox, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(['2']);
  });

  it('uses a custom clear label', () => {
    render(
      <ShopMultiSelect ariaLabel="Filters" value={['ready']} allowClear clearLabel="Reset filters" options={[{ value: 'ready', label: 'Ready' }]} />,
    );
    expect(screen.getByRole('button', { name: 'Reset filters' })).toBeInTheDocument();
  });

  it('elevates popup z-index above ShopModal and localizes loading text inside LanguageProvider', async () => {
    window.localStorage.setItem('language', 'es');
    try {
      render(
        <LanguageProvider>
          <ShopModal open title="Assign users" onClose={jest.fn()}>
            <ShopMultiSelect ariaLabel="Usuarios" open loading options={[]} />
          </ShopModal>
        </LanguageProvider>,
      );
      expect(screen.getByText('Cargando...')).toBeInTheDocument();
      const listbox = screen.getByRole('listbox', { name: 'Usuarios' });
      await waitFor(() => {
        expect(Number(listbox.style.zIndex)).toBeGreaterThanOrEqual(9600);
      });
    } finally {
      window.localStorage.removeItem('language');
    }
  });
});
