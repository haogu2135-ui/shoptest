import { activateFocusTrap, getFocusableElements } from './focusTrap';

describe('focusTrap', () => {
  it('finds focusable elements and excludes masked controls', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <button type="button" class="keep">A</button>
      <button type="button" class="shop-drawer__mask" disabled>Mask</button>
      <button type="button" class="shop-drawer__mask">MaskB</button>
      <button type="button" disabled>Disabled</button>
      <input type="text" value="x" />
      <input type="hidden" value="h" />
    `;
    document.body.appendChild(root);
    const focusables = getFocusableElements(root, { excludeClassNames: ['shop-drawer__mask'] });
    expect(focusables.map((el) => el.tagName + (el.className ? ' ' + el.className : ''))).toEqual(['BUTTON keep', 'INPUT']);
    root.remove();
  });

  it('traps Tab within the panel and restores previous focus on cleanup', () => {
    jest.useFakeTimers();
    const trigger = document.createElement('button');
    trigger.textContent = 'Open';
    document.body.appendChild(trigger);
    trigger.focus();

    const panel = document.createElement('div');
    panel.tabIndex = -1;
    panel.innerHTML = `
      <button type="button" class="first">First</button>
      <button type="button" class="last">Last</button>
    `;
    document.body.appendChild(panel);

    const onEscape = jest.fn();
    const cleanup = activateFocusTrap({
      getPanel: () => panel,
      getInitialFocus: () => panel.querySelector('.first') as HTMLElement,
      onEscape,
      initialFocusDelayMs: 0,
    });

    jest.runOnlyPendingTimers();
    expect(panel.querySelector('.first')).toHaveFocus();

    const last = panel.querySelector('.last') as HTMLButtonElement;
    last.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(panel.querySelector('.first')).toHaveFocus();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    expect(last).toHaveFocus();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onEscape).toHaveBeenCalled();

    cleanup();
    expect(trigger).toHaveFocus();
    panel.remove();
    trigger.remove();
    jest.useRealTimers();
  });

  it('falls back when the preferred focus target is disabled', () => {
    jest.useFakeTimers();
    const panel = document.createElement('div');
    panel.tabIndex = -1;
    panel.innerHTML = '<button type="button" disabled>Disabled</button><button type="button">Enabled</button>';
    document.body.appendChild(panel);

    const cleanup = activateFocusTrap({
      getPanel: () => panel,
      getInitialFocus: () => panel.querySelector('button') as HTMLElement,
    });
    jest.runOnlyPendingTimers();
    expect(panel.querySelectorAll('button')[1]).toHaveFocus();
    cleanup();
    panel.remove();
    jest.useRealTimers();
  });

  it('ref-counts body scroll lock across nested focus traps without leaking overflow', () => {
    document.body.style.overflow = 'auto';
    const outerPanel = document.createElement('div');
    outerPanel.tabIndex = -1;
    outerPanel.innerHTML = '<button type="button">Outer</button>';
    const innerPanel = document.createElement('div');
    innerPanel.tabIndex = -1;
    innerPanel.innerHTML = '<button type="button">Inner</button>';
    document.body.appendChild(outerPanel);
    document.body.appendChild(innerPanel);

    const cleanupOuter = activateFocusTrap({ getPanel: () => outerPanel });
    expect(document.body.style.overflow).toBe('hidden');

    const cleanupInner = activateFocusTrap({ getPanel: () => innerPanel });
    expect(document.body.style.overflow).toBe('hidden');

    cleanupInner();
    expect(document.body.style.overflow).toBe('hidden');

    // Calling cleanup twice must not decrement below active traps.
    cleanupInner();
    expect(document.body.style.overflow).toBe('hidden');

    cleanupOuter();
    expect(document.body.style.overflow).toBe('auto');

    outerPanel.remove();
    innerPanel.remove();
    document.body.style.overflow = '';
  });

  it('compensates desktop scrollbar width on scroll lock and restores body paddingRight on unlock', () => {
    const originalInnerWidth = window.innerWidth;
    const originalClientWidthDescriptor = Object.getOwnPropertyDescriptor(document.documentElement, 'clientWidth');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1185 });
    document.body.style.paddingRight = '4px';

    const panel = document.createElement('div');
    panel.tabIndex = -1;
    panel.innerHTML = '<button type="button">OK</button>';
    document.body.appendChild(panel);

    try {
      const cleanup = activateFocusTrap({ getPanel: () => panel });
      expect(document.body.style.overflow).toBe('hidden');
      expect(document.body.style.paddingRight).toBe('19px');

      cleanup();
      expect(document.body.style.overflow).toBe('');
      expect(document.body.style.paddingRight).toBe('4px');
    } finally {
      panel.remove();
      document.body.style.paddingRight = '';
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth });
      if (originalClientWidthDescriptor) {
        Object.defineProperty(document.documentElement, 'clientWidth', originalClientWidthDescriptor);
      } else {
        delete (document.documentElement as unknown as { clientWidth?: number }).clientWidth;
      }
    }
  });

  it('restores focus to restoreFocusFallback or #shop-main-content when prior trigger is detached', () => {
    jest.useFakeTimers();
    const main = document.createElement('main');
    main.id = 'shop-main-content';
    main.tabIndex = -1;
    document.body.appendChild(main);

    const trigger = document.createElement('button');
    trigger.textContent = 'Ephemeral trigger';
    document.body.appendChild(trigger);
    trigger.focus();

    const panel = document.createElement('div');
    panel.tabIndex = -1;
    panel.innerHTML = '<button type="button">Dialog action</button>';
    document.body.appendChild(panel);

    const cleanup = activateFocusTrap({ getPanel: () => panel });
    jest.runOnlyPendingTimers();
    expect(panel.querySelector('button')).toHaveFocus();

    // Detach original trigger before closing.
    trigger.remove();
    cleanup();
    expect(main).toHaveFocus();

    // Custom restoreFocusFallback wins over #shop-main-content when connected.
    const customFallback = document.createElement('button');
    customFallback.textContent = 'Custom fallback';
    document.body.appendChild(customFallback);
    const secondTrigger = document.createElement('button');
    document.body.appendChild(secondTrigger);
    secondTrigger.focus();

    const cleanupWithFallback = activateFocusTrap({
      getPanel: () => panel,
      restoreFocusFallback: () => customFallback,
    });
    jest.runOnlyPendingTimers();
    secondTrigger.remove();
    cleanupWithFallback();
    expect(customFallback).toHaveFocus();

    customFallback.remove();
    panel.remove();
    main.remove();
    jest.useRealTimers();
  });
});
